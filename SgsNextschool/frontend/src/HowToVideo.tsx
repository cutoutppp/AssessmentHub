import { useState } from 'react'
import { HOW_TO_VIDEO_URL } from './howToVideoUrl'

// วิดีโอไม่ถูกโหลดจนกว่าครูจะกดเปิด
export default function HowToVideo() {
  const [open, setOpen] = useState(false)

  return (
    <div className="mb-6">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold transition-colors cursor-pointer"
      >
        <span aria-hidden="true">{open ? '✕' : '▶'}</span>
        <span>{open ? 'ปิดวิดีโอ' : 'ดูวิดีโอวิธีใช้และวิธีโหลดไฟล์ (2 นาที)'}</span>
      </button>
      {open && (
        <video
          className="mt-4 w-full aspect-video rounded-xl border border-slate-200 bg-slate-900"
          src={HOW_TO_VIDEO_URL}
          poster={HOW_TO_VIDEO_URL.replace(/\.mp4$/, '.jpg')}
          controls
          autoPlay
          playsInline
        />
      )}
    </div>
  )
}
