#!/usr/bin/env python3
"""อัปโหลดวิดีโอขึ้น Cloudflare R2 ผ่าน S3 API (รองรับไฟล์ใหญ่ อัปแบบแบ่งชิ้นอัตโนมัติ)

ใช้:  python3 upload_video.py ep01.mp4 ep02.mp4
      python3 upload_video.py ep01.mp4 --prefix videos/hua-iron-river
      python3 upload_video.py ep01.mp4 --no-faststart

ค่าที่ต้องมี (ใส่ในไฟล์ ~/.r2_env บรรทัดละค่า หรือ export ก่อนรัน):
  R2_ACCOUNT_ID=...
  R2_ACCESS_KEY_ID=...
  R2_SECRET_ACCESS_KEY=...
  R2_BUCKET=ชื่อ bucket
  R2_PUBLIC_BASE=https://pub-xxxx.r2.dev   (ไม่บังคับ ใช้แสดงลิงก์ผลลัพธ์)
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from urllib.parse import quote

DEFAULT_PUBLIC_BASE = 'https://pub-8fca2b7c08c44b409a2ad87721377e05.r2.dev'


def load_env_file():
    path = os.path.expanduser('~/.r2_env')
    if not os.path.exists(path):
        return
    with open(path, encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            k, v = line.split('=', 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def need(name):
    v = os.environ.get(name)
    if not v:
        sys.exit(f'ไม่พบ {name} - ใส่ในไฟล์ ~/.r2_env หรือ export ก่อนรัน')
    return v


class Progress:
    def __init__(self, total):
        self.total = total
        self.seen = 0
        self.lock = threading.Lock()

    def __call__(self, n):
        with self.lock:
            self.seen += n
            pct = self.seen / self.total * 100 if self.total else 100
            print(f'\r  อัปโหลด {pct:5.1f}%  ({self.seen / 1e6:,.0f}/{self.total / 1e6:,.0f} MB)', end='', flush=True)


def make_client(account_id, key_id, secret):
    import boto3
    from botocore.config import Config

    kwargs = dict(signature_version='s3v4', retries={'max_attempts': 5})
    try:
        cfg = Config(request_checksum_calculation='when_required',
                     response_checksum_validation='when_required', **kwargs)
    except TypeError:  # boto3 รุ่นเก่า ไม่มีตัวเลือกนี้
        cfg = Config(**kwargs)
    return boto3.client(
        's3',
        endpoint_url=f'https://{account_id}.r2.cloudflarestorage.com',
        aws_access_key_id=key_id,
        aws_secret_access_key=secret,
        region_name='auto',
        config=cfg,
    )


def faststart(src, tmpdir):
    """ย้ายข้อมูลเริ่มเล่นไปไว้หน้าไฟล์ ให้เริ่มดูได้ทันทีและกดข้ามได้ลื่น (ไม่เข้ารหัสใหม่)"""
    out = os.path.join(tmpdir, os.path.basename(src))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', src,
                    '-c', 'copy', '-movflags', '+faststart', out], check=True)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('files', nargs='+')
    ap.add_argument('--prefix', default='videos', help='โฟลเดอร์ใน bucket (ค่าเริ่มต้น videos)')
    ap.add_argument('--no-faststart', action='store_true', help='ไม่ต้องรัน ffmpeg faststart ก่อนอัป')
    args = ap.parse_args()

    load_env_file()
    account = need('R2_ACCOUNT_ID')
    key_id = need('R2_ACCESS_KEY_ID')
    secret = need('R2_SECRET_ACCESS_KEY')
    bucket = need('R2_BUCKET')
    public_base = os.environ.get('R2_PUBLIC_BASE', DEFAULT_PUBLIC_BASE).rstrip('/')

    try:
        from boto3.s3.transfer import TransferConfig
    except ImportError:
        sys.exit('ยังไม่ได้ติดตั้ง boto3 - รัน: pip3 install boto3 --break-system-packages')

    client = make_client(account, key_id, secret)
    transfer = TransferConfig(multipart_threshold=64 * 1024 * 1024,
                              multipart_chunksize=64 * 1024 * 1024,
                              max_concurrency=4)
    use_fast = not args.no_faststart and shutil.which('ffmpeg') is not None
    if not args.no_faststart and not use_fast:
        print('หมายเหตุ: ไม่พบ ffmpeg ข้ามขั้น faststart (ติดตั้งด้วย brew install ffmpeg)')

    results = []
    for src in args.files:
        src = os.path.expanduser(src)
        if not os.path.isfile(src):
            print(f'ข้าม: ไม่พบไฟล์ {src}')
            continue
        name = os.path.basename(src).replace(' ', '-')
        key = f"{args.prefix.strip('/')}/{name}"
        print(f'\n{name}')
        tmpdir = tempfile.mkdtemp(prefix='r2up_')
        try:
            path = src
            if use_fast:
                print('  ทำ faststart...')
                path = faststart(src, tmpdir)
            size = os.path.getsize(path)
            client.upload_file(path, bucket, key,
                               ExtraArgs={'ContentType': 'video/mp4'},
                               Config=transfer, Callback=Progress(size))
            print()
            results.append(f'{public_base}/{quote(key)}')
        except Exception as e:
            print(f'\n  ล้มเหลว: {e}')
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)

    if results:
        print('\nลิงก์สำหรับวางในช่อง "ลิงก์วิดีโอ" ของหน้า /admin:')
        for r in results:
            print(' ', r)


if __name__ == '__main__':
    main()
