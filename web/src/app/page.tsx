import Link from "next/link";
import { Timer, Users, Tv, ArrowRight } from "lucide-react";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-5 py-14 sm:px-8">
      <header className="mb-10 max-w-2xl">
        <p className="text-[13px] font-semibold tracking-wide text-[var(--accent-text)]">
          TIMING GATE · PHASE 3
        </p>
        <h1 className="mt-2 text-[34px] font-bold leading-[41px] tracking-tight text-[var(--label)] sm:text-[42px] sm:leading-[48px]">
          ระบบจับเวลาวิ่งไร้สายและจัดคิวสนาม
        </h1>
        <p className="mt-3 text-[17px] leading-[25px] text-[var(--label-2)]">
          เชื่อมต่อบอร์ด Master ผ่าน USB จับเวลาผ่านลำแสงอัตโนมัติ พร้อมจัดคิวและติดตามผลสดบนมือถือ
        </p>
      </header>

      <section className="grid gap-4 md:grid-cols-12">
        {/* Primary Role: Field Operator (Admin) */}
        <Link
          href="/admin"
          className="group flex flex-col justify-between rounded-[22px] bg-[var(--accent-fill)] p-7 text-white shadow-sm transition hover:bg-[var(--accent-fill-hover)] md:col-span-6"
        >
          <div>
            <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-[14px] bg-white/18 text-white">
              <Timer className="h-6 w-6" />
            </div>
            <h2 className="text-[22px] font-bold leading-[28px]">ควบคุมสนาม (Admin)</h2>
            <p className="mt-2 text-[15px] leading-[22px] text-white/90">
              สำหรับเจ้าหน้าที่ — เชื่อม USB หรือจำลองบอร์ด กดพร้อมจับเวลาครั้งเดียวแล้วบันทึกทุกรอบอัตโนมัติ จัดคิว Void/ลบสถิติที่ผิด และส่งออก CSV
            </p>
          </div>
          <div className="mt-8 inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-white">
            เปิดหน้าควบคุมสนาม <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
          </div>
        </Link>

        {/* Secondary Roles */}
        <div className="grid gap-4 md:col-span-6">
          <Link
            href="/join"
            className="group flex items-center justify-between gap-4 rounded-[22px] border border-[var(--separator)] bg-[var(--bg-cell)] p-6 transition hover:border-[var(--accent)]"
          >
            <div className="flex items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[var(--accent-green)] text-white">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-[17px] font-semibold leading-[22px] text-[var(--label)]">
                  นักวิ่ง (Mobile)
                </h2>
                <p className="mt-1 text-[15px] leading-[20px] text-[var(--label-2)]">
                  กรอกรหัสงานหรือสแกน QR เพื่อเข้าคิวและดูเวลาส่วนตัว
                </p>
              </div>
            </div>
            <ArrowRight className="h-5 w-5 shrink-0 text-[var(--accent-text)] transition group-hover:translate-x-0.5" />
          </Link>

          <Link
            href="/board"
            className="group flex items-center justify-between gap-4 rounded-[22px] border border-[var(--separator)] bg-[var(--bg-cell)] p-6 transition hover:border-[var(--accent)]"
          >
            <div className="flex items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#1c1c1e] text-[#4da3ff]">
                <Tv className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-[17px] font-semibold leading-[22px] text-[var(--label)]">
                  จอทีวีข้างสนาม (Display Board)
                </h2>
                <p className="mt-1 text-[15px] leading-[20px] text-[var(--label-2)]">
                  แสดงเวลาขนาดใหญ่ คิวถัดไป Top 5 และป้าย QR หน้าสนาม
                </p>
              </div>
            </div>
            <ArrowRight className="h-5 w-5 shrink-0 text-[var(--accent-text)] transition group-hover:translate-x-0.5" />
          </Link>
        </div>
      </section>
    </main>
  );
}
