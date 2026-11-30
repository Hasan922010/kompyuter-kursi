import { useGetTeachers, useGetSettings } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useState } from "react";

const DAYS = [
  { label: "Dushanba", num: 1 },
  { label: "Seshanba", num: 2 },
  { label: "Chorshanba", num: 3 },
  { label: "Payshanba", num: 4 },
  { label: "Juma", num: 5 },
];

const COLORS = [
  "bg-blue-100 border-blue-300 text-blue-800 dark:bg-blue-900/30 dark:border-blue-700 dark:text-blue-300",
  "bg-green-100 border-green-300 text-green-800 dark:bg-green-900/30 dark:border-green-700 dark:text-green-300",
  "bg-purple-100 border-purple-300 text-purple-800 dark:bg-purple-900/30 dark:border-purple-700 dark:text-purple-300",
  "bg-orange-100 border-orange-300 text-orange-800 dark:bg-orange-900/30 dark:border-orange-700 dark:text-orange-300",
  "bg-pink-100 border-pink-300 text-pink-800 dark:bg-pink-900/30 dark:border-pink-700 dark:text-pink-300",
  "bg-cyan-100 border-cyan-300 text-cyan-800 dark:bg-cyan-900/30 dark:border-cyan-700 dark:text-cyan-300",
  "bg-yellow-100 border-yellow-300 text-yellow-800 dark:bg-yellow-900/30 dark:border-yellow-700 dark:text-yellow-300",
  "bg-red-100 border-red-300 text-red-800 dark:bg-red-900/30 dark:border-red-700 dark:text-red-300",
];

export default function Jadval() {
  const [teacherFilter, setTeacherFilter] = useState<string>("all");
  const { data: teachersData } = useGetTeachers({ limit: 100 });
  const { data: settings } = useGetSettings();

  const shiftsToShow: string[] = settings?.shifts?.length
    ? settings.shifts
    : ["08:00-10:00", "10:00-12:00", "13:00-15:00", "15:00-17:00"];

  const { data: studentsData, isLoading } = useQuery({
    queryKey: ["students-schedule", teacherFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: "500", status: "active" });
      if (teacherFilter !== "all") params.set("teacherId", teacherFilter);
      const res = await fetch(`/api/students?${params}`, { credentials: "include" });
      return res.json();
    },
  });

  const students: any[] = studentsData?.data || [];

  // Build timetable: { shift -> { dayNum -> students[] } }
  const timetable: Record<string, Record<number, any[]>> = {};
  for (const shift of shiftsToShow) {
    timetable[shift] = {};
    for (const day of DAYS) timetable[shift][day.num] = [];
  }

  for (const s of students) {
    const scheduledDays = (s.scheduleDays || "1,2,3,4,5").split(",").map(Number);
    const shift = s.shift;
    if (timetable[shift]) {
      for (const dayNum of scheduledDays) {
        if (timetable[shift][dayNum]) {
          timetable[shift][dayNum].push(s);
        }
      }
    }
  }

  const teacherColorMap: Record<number, string> = {};
  let colorIdx = 0;
  for (const s of students) {
    if (!teacherColorMap[s.teacherId]) {
      teacherColorMap[s.teacherId] = COLORS[colorIdx % COLORS.length];
      colorIdx++;
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><CalendarDays className="h-6 w-6" />Haftalik Dars Jadvali</h1>
          <p className="text-muted-foreground text-sm mt-1">Barcha guruhlar va o'qituvchilarning haftalik jadvali</p>
        </div>
        <Select value={teacherFilter} onValueChange={setTeacherFilter}>
          <SelectTrigger className="w-[200px]"><SelectValue placeholder="O'qituvchi" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha o'qituvchilar</SelectItem>
            {teachersData?.data?.map((t: any) => <SelectItem key={t.id} value={t.id.toString()}>{t.fullName.split(" ")[0]}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {/* Legend */}
      {!isLoading && teacherColorMap && (
        <div className="flex flex-wrap gap-2">
          {teachersData?.data?.filter((t: any) => teacherColorMap[t.id]).map((t: any) => (
            <div key={t.id} className={`flex items-center gap-1.5 px-2 py-1 rounded border text-xs font-medium ${teacherColorMap[t.id]}`}>
              {t.fullName.split(" ")[0]}
            </div>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
        </div>
      ) : (
        <div className="border rounded-lg overflow-x-auto">
          <table className="w-full min-w-[700px]">
            <thead>
              <tr className="border-b bg-muted/40">
                <th className="text-left p-3 text-sm font-semibold w-32">
                  <div className="flex items-center gap-1"><Clock className="h-4 w-4" />Smena</div>
                </th>
                {DAYS.map(d => (
                  <th key={d.num} className="text-center p-3 text-sm font-semibold">{d.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shiftsToShow.map((shift, si) => {
                const hasAny = DAYS.some(d => (timetable[shift]?.[d.num] || []).length > 0);
                return (
                  <tr key={shift} className={`border-b ${si % 2 === 0 ? "bg-background" : "bg-muted/10"}`}>
                    <td className="p-3 text-sm font-semibold text-muted-foreground whitespace-nowrap">{shift}</td>
                    {DAYS.map(d => {
                      const cellStudents = timetable[shift]?.[d.num] || [];
                      const uniqueTeachers = [...new Map(cellStudents.map(s => [s.teacherId, s])).values()];
                      return (
                        <td key={d.num} className="p-2 align-top">
                          {uniqueTeachers.length === 0 ? (
                            <div className="h-16 flex items-center justify-center text-muted-foreground/30 text-xs">—</div>
                          ) : (
                            <div className="space-y-1.5">
                              {uniqueTeachers.map(s => {
                                const teacherStudents = cellStudents.filter((st: any) => st.teacherId === s.teacherId);
                                const colorClass = teacherColorMap[s.teacherId] || COLORS[0];
                                return (
                                  <div key={s.teacherId} className={`rounded border p-1.5 text-xs ${colorClass}`}>
                                    <div className="font-semibold leading-tight">{s.teacherName?.split(" ")[0] || "O'q."}</div>
                                    <div className="text-xs opacity-75">{teacherStudents.length} o'quvchi</div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Summary stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="border rounded-lg p-4 text-center bg-card">
          <p className="text-2xl font-bold">{students.length}</p>
          <p className="text-sm text-muted-foreground">Faol o'quvchilar</p>
        </div>
        <div className="border rounded-lg p-4 text-center bg-card">
          <p className="text-2xl font-bold">{new Set(students.map(s => s.teacherId)).size}</p>
          <p className="text-sm text-muted-foreground">Faol o'qituvchilar</p>
        </div>
        <div className="border rounded-lg p-4 text-center bg-card">
          <p className="text-2xl font-bold">{shiftsToShow.length}</p>
          <p className="text-sm text-muted-foreground">Smenalar</p>
        </div>
        <div className="border rounded-lg p-4 text-center bg-card">
          <p className="text-2xl font-bold">{students.filter(s => s.weeklyDays === 3).length}</p>
          <p className="text-sm text-muted-foreground">3 kunlik o'quvchilar</p>
        </div>
      </div>
    </div>
  );
}
