# เชื่อม Mux DRM กับ Xianhua

โค้ดพร้อมรองรับ DRM แต่ยังไม่ได้เปิดบริการ Mux หรือเข้ารหัสวิดีโอจริง การเพิ่มชื่อ Playback ID ในไฟล์ตั้งค่าเพียงอย่างเดียวไม่ทำให้วิดีโอถูกเข้ารหัส

## ขั้นตอนในบัญชี Mux

1. เข้าสู่ [Mux Dashboard](https://dashboard.mux.com/) เลือก environment ที่จะใช้ แล้วเปิด Settings → Digital Rights Management เพื่อขอใช้ DRM ต้องพิจารณาค่าบริการของ Mux ก่อนเปิดใช้งาน
2. เมื่อ Mux เปิด DRM ให้ environment แล้ว จะได้รับ DRM Configuration ID สำหรับสร้างวิดีโอที่ป้องกัน DRM การรองรับ Safari/iOS ต้องดำเนินการ FairPlay กับ Apple ตามคู่มือ Mux เพิ่มเติม
3. สร้างวิดีโอทดสอบที่คุณมีสิทธิ์ใช้งาน โดยใช้คุณภาพ `plus` หรือ `premium` และ `advanced_playback_policies` ที่มี `policy: "drm"` กับ `drm_configuration_id` อย่าใช้ Playback ID แบบ Public หรือ Signed ธรรมดาแทน DRM
4. สร้าง Signing Key ใน environment เดียวกัน แล้วเก็บ Key ID และ Base64 Private Key ใน `.env.local` ฝั่งเซิร์ฟเวอร์
5. คัดลอก **DRM Playback ID** ของวิดีโอที่พร้อมเล่นแล้ว นำไปเพิ่มในรายการ `MUX_DRM_PLAYBACK_IDS` และใส่ลิงก์ `https://stream.mux.com/PLAYBACK_ID.m3u8` ให้ตอนทดสอบผ่านหน้าแอดมินของฐานข้อมูลทดสอบ

ตัวอย่างการสร้าง asset สำหรับผู้ดูแลที่เรียก Mux API (โค้ดนี้เป็นเพียงตัวอย่าง ไม่ได้รันหรือส่งไฟล์):

```json
{
  "inputs": [{ "url": "URL_OF_YOUR_AUTHORIZED_TEST_VIDEO" }],
  "video_quality": "plus",
  "advanced_playback_policies": [
    { "policy": "drm", "drm_configuration_id": "YOUR_DRM_CONFIGURATION_ID" }
  ]
}
```

## การตั้งค่าบนเครื่อง

เพิ่มใน `.env.local` โดยไม่เปลี่ยนคีย์ Supabase/R2 ที่ใช้งานอยู่:

```dotenv
MUX_SIGNING_KEY_ID=YOUR_SIGNING_KEY_ID
MUX_SIGNING_PRIVATE_KEY=YOUR_BASE64_PRIVATE_KEY
MUX_DRM_PLAYBACK_IDS=YOUR_DRM_PLAYBACK_ID,ANOTHER_DRM_PLAYBACK_ID
MUX_REQUIRE_DRM_FOR_PREMIUM=false
```

รายการ ID ใช้เทียบแบบตรงตัว ไม่ใช่ชื่อ asset หรือ URL เว็บเชื่อถือรายการที่ผู้ดูแลใส่นี้ และไม่ได้เรียก Mux API เพื่อตรวจ policy ทุกครั้ง ต้องยืนยันจาก Mux ว่า ID ทุกตัวเป็น policy `drm` จริงก่อนเปิดให้ผู้ชม

`MUX_REQUIRE_DRM_FOR_PREMIUM=false` ใช้ระหว่างทยอยย้ายวิดีโอ รายการ Mux ที่อยู่ใน `MUX_DRM_PLAYBACK_IDS` จะได้รับ DRM token ส่วน Signed Mux และ R2 เดิมยังเล่นตามปกติ เมื่อย้ายตอน Premium ครบและทดสอบ DRM จริงผ่านแล้ว จึงตั้งเป็น `true` และ restart เว็บ ตอน Premium ที่ไม่ใช่ DRM ในรายการจะถูกปฏิเสธ (503 `drm_required`) รวมถึงการดูตัวอย่างโดยแอดมิน และไม่ส่งลิงก์ R2 สำรองให้

การบังคับ DRM ไม่ลบหรือปิดลิงก์ Public ที่มีอยู่ใน Mux/R2 ต้องปิดช่องทาง Public ของสำเนาวิดีโอเดียวกันแยกต่างหากหลังตรวจสอบการย้ายเสร็จ งานครั้งนี้ไม่ได้เปลี่ยนข้อมูลหรือสิทธิ์ในบริการภายนอก

## พฤติกรรมของโค้ด

- `/api/video/[episodeId]` ตรวจสิทธิ์ Free/Member/Premium ตามเดิมก่อนออกโทเคน
- Mux playback JWT ใช้ `aud: "v"` ส่วน DRM license JWT ใช้ `aud: "d"` เซ็น RSA-SHA256 เฉพาะบนเซิร์ฟเวอร์ และไม่เปิด offline license
- โทเคนทั้งสองมีวันหมดอายุเดียวกัน และไม่เกินวันหมดอายุสมาชิก Premium สำหรับผู้ชมทั่วไป อายุโทเคนควบคุมการขอเล่น/ขอใบอนุญาตใหม่ ไม่ใช่การเพิกถอนใบอนุญาตที่ออกไปแล้วทันที
- Mux Player ได้รับ `tokens.playback` และ `tokens.drm` เพื่อเลือก Widevine/FairPlay/PlayReady ตามอุปกรณ์
- ถ้าเซ็นไม่สำเร็จหรือเล่น DRM ไม่ได้ จะไม่ถอยไปเปิดไฟล์ MP4 แบบไม่ป้องกัน

## ทดสอบ

```sh
npm test
npm run build
npm run start -- --hostname 127.0.0.1 --port 3100
```

ชุดอัตโนมัติใช้คีย์ RSA จำลองและ mock บริการภายนอก ครอบคลุมลายเซ็น/claims ของ DRM, สิทธิ์ผู้ชม, วันหมดอายุ, strict mode และการไม่ส่ง URL สำรอง รวมกับชุดเดิมทั้งหมด 22 กรณี ไม่ถือเป็นหลักฐานว่า Mux เปิด encryption ให้ asset แล้ว

ก่อนใช้งานจริง ต้องทดสอบ DRM asset ของบัญชีบน Chrome และ Safari/iOS ที่ต้องรองรับ รวมกรณีไม่ล็อกอิน สมาชิกหมดอายุ ผู้ชม Premium ที่มีสิทธิ์ และลิงก์ไม่มีโทเคน การป้องกันการบันทึกหน้าจอขึ้นกับอุปกรณ์และเบราว์เซอร์ จึงรับประกันป้องกันการคัดลอกทั้งหมดไม่ได้

อ้างอิง: [คู่มือ Mux DRM](https://www.mux.com/docs/guides/protect-videos-with-drm), [Signed Playback](https://www.mux.com/docs/guides/secure-video-playback), [ค่าบริการ Mux](https://www.mux.com/pricing)
