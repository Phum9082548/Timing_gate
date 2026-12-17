import Link from "next/link";
import { Timer, Users, Tv, ArrowRight } from "lucide-react";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-4xl px-5 py-14">
      <header className="mb-10 text-center">
        <div className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1 text-xs font-medium text-[#007aff] shadow-2xs">
          Timing Gate · Phase 3
        </div>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-[#1d1d1f] sm:text-4xl">
          ระบบจับเวลาวิ่งไร้สายและจัดคิวสนาม
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#86868b] sm:text-base">
          เชื่อมต่อบอร์ด Master ผ่าน USB พร้อมจัดคิววิ่งอัตโนมัติ และให้นักวิ่งติดตามเวลา Pace และ PR สดๆ บนมือถือ
        </p>
      </header>

      <section className="grid gap-4 md:grid-cols-3">
        <Link
          href="/admin"
          className="group flex flex-col justify-between rounded-3xl border border-[#e5e5ea] bg-white p-6 shadow-2xs transition hover:-translate-y-0.5 hover:shadow-md"
        >
          <div>
            <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#007aff] text-white">
              <Timer className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-[#1d1d1f]">ควบคุมสนาม (Admin)</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#86868b]">
              สำหรับ Laptop เจ้าหน้าที่ — เชื่อม USB หรือจำลองบอร์ด จัดคิววิ่ง และส่งออก CSV
            </p>
          </div>
          <div className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-[#007aff]">
            เปิดหน้าควบคุม <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
          </div>
        </Link>

        <Link
          href="/join"
          className="group flex flex-col justify-between rounded-3xl border border-[#e5e5ea] bg-white p-6 shadow-2xs transition hover:-translate-y-0.5 hover:shadow-md"
        >
          <div>
            <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#34c759] text-white">
              <Users className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-[#1d1d1f]">นักวิ่ง (Mobile)</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#86868b]">
              กรอกรหัสงานหรือสแกน QR เพื่อเข้าคิวและดูเวลาบนมือถือง่ายๆ ไม่ต้องล็อกอิน
            </p>
          </div>
          <div className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-[#007aff]">
            เช็กอินเข้าคิว <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
          </div>
        </Link>

        <Link
          href="/board"
          className="group flex flex-col justify-between rounded-3xl border border-[#e5e5ea] bg-white p-6 shadow-2xs transition hover:-translate-y-0.5 hover:shadow-md"
        >
          <div>
            <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#1c1c1e] text-[#0a84ff]">
              <Tv className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-[#1d1d1f]">จอทีวีข้างสนาม</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#86868b]">
              แสดงนาฬิกาจับเวลาขนาดใหญ่ คิวถัดไป Top 5 และป้าย QR หน้าสนาม
            </p>
          </div>
          <div className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-[#007aff]">
            เปิด Display Board <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
          </div>
        </Link>
      </section>
    </main>
  );
}
