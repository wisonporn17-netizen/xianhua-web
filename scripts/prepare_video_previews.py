#!/usr/bin/env python3
"""Create bounded R2 previews; requires ffmpeg, ffprobe and boto3. Does not charge money."""
import concurrent.futures, json, os, pathlib, subprocess, tempfile, urllib.request, urllib.parse
import boto3
from botocore.config import Config

ROOT = pathlib.Path(__file__).resolve().parents[1]
for line in (ROOT / '.env.local').read_text().splitlines():
    if '=' in line and not line.startswith('#'):
        k, v = line.split('=', 1)
        os.environ.setdefault(k, v.strip().strip('"').strip("'"))

def api(method, resource, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(os.environ['NEXT_PUBLIC_SUPABASE_URL'] + '/rest/v1/' + resource, data=data, method=method, headers={
        'apikey': os.environ['SUPABASE_SERVICE_KEY'],
        'Authorization': 'Bearer ' + os.environ['SUPABASE_SERVICE_KEY'],
        'Content-Type': 'application/json', 'Prefer': 'return=minimal',
    })
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
        return json.loads(raw) if raw else None

s3 = boto3.client('s3', endpoint_url='https://' + os.environ['R2_ACCOUNT_ID'] + '.r2.cloudflarestorage.com', aws_access_key_id=os.environ['R2_ACCESS_KEY_ID'], aws_secret_access_key=os.environ['R2_SECRET_ACCESS_KEY'], region_name='auto', config=Config(signature_version='s3v4', request_checksum_calculation='when_required', response_checksum_validation='when_required'))
bucket = os.environ['R2_BUCKET']

def prepare(source):
    episode = source['episode_id']
    parsed = urllib.parse.urlparse(source['video_url'])
    if parsed.hostname == 'stream.mux.com': return {'episode': episode, 'preview': 'Mux instant clip'}
    key = urllib.parse.unquote(parsed.path.lstrip('/'))
    signed = s3.generate_presigned_url('get_object', Params={'Bucket': bucket, 'Key': key}, ExpiresIn=3600)
    preview_key = 'previews/' + episode + '/preview-240s-480p.mp4'
    with tempfile.TemporaryDirectory(prefix='xianhua-preview-') as folder:
        out = pathlib.Path(folder) / 'preview.mp4'
        args = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', signed, '-t', '240', '-vf', 'scale=854:480:force_original_aspect_ratio=decrease:force_divisible_by=2', '-c:v', 'h264_videotoolbox', '-b:v', '900k', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', str(out)]
        result = subprocess.run(args, capture_output=True, timeout=900)
        if result.returncode: raise RuntimeError(episode + ': encoding failed; signed source URL hidden')
        meta = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=width,height,codec_type', '-of', 'json', str(out)]))
        video = next(s for s in meta['streams'] if s['codec_type'] == 'video')
        duration = float(meta['format']['duration'])
        if duration > 240.1 or video['height'] > 480 or video['width'] > 854: raise RuntimeError('Preview limits exceeded')
        s3.upload_file(str(out), bucket, preview_key, ExtraArgs={'ContentType': 'video/mp4', 'CacheControl': 'private, max-age=900'})
        preview_url = parsed.scheme + '://' + parsed.netloc + '/' + urllib.parse.quote(preview_key)
        api('PATCH', 'video_sources?episode_id=eq.' + urllib.parse.quote(episode), {'preview_url': preview_url})
        return {'episode': episode, 'duration': duration, 'size': [video['width'], video['height']], 'uploaded': True}

if __name__ == '__main__':
    sources = api('GET', 'video_sources?select=episode_id,video_url')
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        for result in pool.map(prepare, sources): print(json.dumps(result), flush=True)
