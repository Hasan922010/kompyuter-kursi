import { useState, useEffect } from "react";
import { 
  useGetAttendance, 
  useSaveAttendance, 
  useGetTeachers, 
  getGetAttendanceQueryKey,
  getGetAttendanceMissingDaysQueryKey,
  getGetAttendanceMonthlyDebtQueryKey,
  getGetStudentsQueryKey,
  useGetSettings,
  useGetAttendanceMissingDays,
  useGetAttendanceMonthlyDebt,
  useBulkSaveAttendance,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Save, Zap, CheckSquare, Square, TrendingUp, AlertCircle, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { format } from "date-fns";
import { uz } from "date-fns/locale";

const UZBEK_MONTHS = [
  "Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun",
  "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"
];

function getWeekdayUz(dateStr: string): string {
  const days = ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"];
  const d = new Date(dateStr);
  return days[d.getDay()];
}

export default function Davomad() {
  const today = format(new Date(), "yyyy-MM-dd");
  const currentMonth = format(new Date(), "yyyy-MM");

  const [date, setDate] = useState<string>(today);
  const [teacherId, setTeacherId] = useState<string>("");
  const [shift, setShift] = useState<string>("");

  const isWeekend = (dateStr: string) => {
    const d = new Date(dateStr + "T00:00:00");
    return d.getDay() === 0 || d.getDay() === 6;
  };

  const [quickOpen, setQuickOpen] = useState(false);
  const [quickMonth, setQuickMonth] = useState<string>(currentMonth);
  const [quickTeacherId, setQuickTeacherId] = useState<string>("");
  const [quickShift, setQuickShift] = useState<string>("");

  // Monthly debt tab state
  const [debtMonth, setDebtMonth] = useState<string>(currentMonth);
  const [debtTeacherId, setDebtTeacherId] = useState<string>("");
  const [debtShift, setDebtShift] = useState<string>("");
  const [selectedDays, setSelectedDays] = useState<Set<string>>(new Set());
  const [defaultStatus, setDefaultStatus] = useState<"present" | "excused" | "absent">("present");
  
  const { data: settings } = useGetSettings();
  const { data: teachers } = useGetTeachers({ limit: 100 });
  
  const { data: attendanceData, isLoading } = useGetAttendance(
    { date, teacherId: teacherId ? Number(teacherId) : undefined, shift },
    { query: { enabled: !!teacherId && !!shift && !!date, queryKey: getGetAttendanceQueryKey({ date, teacherId: Number(teacherId), shift }) } }
  );

  const missingParams = { teacherId: quickTeacherId ? Number(quickTeacherId) : 0, shift: quickShift, month: quickMonth };
  const { data: missingData, isLoading: isMissingLoading, refetch: refetchMissing } = useGetAttendanceMissingDays(
    missingParams,
    { query: { enabled: !!quickTeacherId && !!quickShift && !!quickMonth, queryKey: getGetAttendanceMissingDaysQueryKey(missingParams) } as any }
  );

  const debtParams = { teacherId: debtTeacherId ? Number(debtTeacherId) : 0, shift: debtShift, month: debtMonth };
  const { data: debtData, isLoading: isDebtLoading } = useGetAttendanceMonthlyDebt(
    debtParams,
    { query: { enabled: !!debtTeacherId && !!debtShift && !!debtMonth, queryKey: getGetAttendanceMonthlyDebtQueryKey(debtParams) } as any }
  );

  const [isSyncing, setIsSyncing] = useState(false);
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupPreview, setCleanupPreview] = useState<any>(null);
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [cleanupRunning, setCleanupRunning] = useState(false);
  const saveAttendance = useSaveAttendance();
  const bulkSaveAttendance = useBulkSaveAttendance();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const handleOpenCleanup = async () => {
    setCleanupOpen(true);
    setCleanupLoading(true);
    setCleanupPreview(null);
    try {
      const res = await fetch("/api/attendance/cleanup-invalid", { credentials: "include" });
      const json = await res.json();
      setCleanupPreview(json);
    } catch {
      toast({ title: "Tekshirishda xatolik", variant: "destructive" });
      setCleanupOpen(false);
    } finally {
      setCleanupLoading(false);
    }
  };

  const handleRunCleanup = async () => {
    setCleanupRunning(true);
    try {
      const res = await fetch("/api/attendance/cleanup-invalid", { method: "POST", credentials: "include" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Xatolik");
      toast({ title: `${json.deleted} ta noto'g'ri yozuv o'chirildi` });
      setCleanupOpen(false);
      queryClient.invalidateQueries({ queryKey: getGetStudentsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetAttendanceQueryKey() });
    } catch (e: any) {
      toast({ title: e.message || "O'chirishda xatolik", variant: "destructive" });
    } finally {
      setCleanupRunning(false);
    }
  };

  const handleSyncDebt = async () => {
    if (!debtTeacherId || !debtShift || !debtMonth) return;
    setIsSyncing(true);
    try {
      const res = await fetch("/api/attendance/sync-debt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teacherId: Number(debtTeacherId), shift: debtShift, month: debtMonth }),
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Xatolik");
      toast({ title: json.message || "Qarzlar yangilandi" });
      queryClient.invalidateQueries({ queryKey: getGetStudentsQueryKey() });
    } catch (e: any) {
      toast({ title: e.message || "Sinxronlash xatosi", variant: "destructive" });
    } finally {
      setIsSyncing(false);
    }
  };

  const [records, setRecords] = useState<Record<number, "present" | "excused" | "absent">>({});
  const [groupMinStartDate, setGroupMinStartDate] = useState<string>("");

  useEffect(() => {
    if (attendanceData && attendanceData.length > 0) {
      const newRecords: Record<number, "present" | "excused" | "absent"> = {};
      attendanceData.forEach(item => {
        newRecords[item.studentId] = item.status;
      });
      setRecords(newRecords);
      // Track the earliest student start date in this group
      const minDate = attendanceData.reduce((min, item) => {
        return item.startDate && item.startDate < min ? item.startDate : min;
      }, attendanceData[0].startDate || "");
      if (minDate) setGroupMinStartDate(minDate);
    }
  }, [attendanceData]);

  useEffect(() => {
    if (missingData?.missingDays) {
      setSelectedDays(new Set(missingData.missingDays));
    }
  }, [missingData]);

  const handleStatusChange = (studentId: number, status: "present" | "excused" | "absent") => {
    setRecords(prev => ({ ...prev, [studentId]: status }));
  };

  const handleSave = () => {
    if (!teacherId || !shift || !date) {
      toast({ title: "Iltimos barcha filtrlarni tanlang", variant: "destructive" });
      return;
    }

    const payload = {
      date,
      shift,
      records: Object.entries(records).map(([studentId, status]) => ({
        studentId: Number(studentId),
        status,
      })),
    };

    if (isWeekend(date)) {
      toast({ title: "Dam olish kunida davomat saqlab bo'lmaydi", variant: "destructive" });
      return;
    }

    saveAttendance.mutate(
      { data: payload },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetAttendanceQueryKey() });
          toast({ title: "Davomat saqlandi" });
        },
        onError: (err: any) => {
          const msg = err?.data?.error || "Xatolik yuz berdi";
          toast({ title: msg, variant: "destructive" });
        }
      }
    );
  };

  const handleOpenQuick = () => {
    setQuickTeacherId(teacherId || "");
    setQuickShift(shift || "");
    setQuickMonth(currentMonth);
    setSelectedDays(new Set());
    setDefaultStatus("present");
    setQuickOpen(true);
  };

  const toggleDay = (day: string) => {
    setSelectedDays(prev => {
      const next = new Set(prev);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return next;
    });
  };

  const toggleAll = () => {
    if (!missingData?.missingDays) return;
    if (selectedDays.size === missingData.missingDays.length) {
      setSelectedDays(new Set());
    } else {
      setSelectedDays(new Set(missingData.missingDays));
    }
  };

  const handleBulkSave = () => {
    if (!quickTeacherId || !quickShift) {
      toast({ title: "O'qituvchi va smenani tanlang", variant: "destructive" });
      return;
    }
    if (selectedDays.size === 0) {
      toast({ title: "Kamida bitta kun tanlang", variant: "destructive" });
      return;
    }

    bulkSaveAttendance.mutate(
      {
        data: {
          teacherId: Number(quickTeacherId),
          shift: quickShift,
          days: Array.from(selectedDays).sort(),
          defaultStatus,
        },
      },
      {
        onSuccess: (result) => {
          queryClient.invalidateQueries({ queryKey: getGetAttendanceQueryKey() });
          refetchMissing();
          toast({ title: `${result.savedDays} kun, ${result.savedRecords} ta yozuv saqlandi` });
          setQuickOpen(false);
        },
        onError: () => {
          toast({ title: "Xatolik yuz berdi", variant: "destructive" });
        },
      }
    );
  };

  const shiftsToShow = settings?.shifts?.length
    ? settings.shifts
    : ["08:00-10:00", "10:00-12:00", "13:00-15:00", "15:00-17:00"];

  const teacherName = teachers?.data.find(t => t.id === Number(quickTeacherId))?.fullName;

  const [mYear, mMonIdx] = quickMonth ? quickMonth.split("-").map(Number) : [0, 0];
  const monthLabel = mMonIdx ? `${UZBEK_MONTHS[mMonIdx - 1]} ${mYear}` : "";

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Davomat</h1>
          <p className="text-muted-foreground">O'quvchilar davomatini belgilash.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleOpenCleanup} className="gap-2 text-red-600 border-red-200 hover:bg-red-50">
            <Trash2 className="h-4 w-4" />
            Noto'g'ri tozalash
          </Button>
          <Button variant="outline" onClick={handleOpenQuick} className="gap-2">
            <Zap className="h-4 w-4 text-yellow-500" />
            Tez davomat
          </Button>
        </div>
      </div>

      {/* Cleanup dialog */}
      <Dialog open={cleanupOpen} onOpenChange={setCleanupOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <Trash2 className="h-5 w-5" /> Noto'g'ri davomatlarni tozalash
            </DialogTitle>
            <DialogDescription>
              O'quvchi o'qishni boshlagan sanadan <strong>oldingi</strong> barcha davomad yozuvlari o'chiriladi.
            </DialogDescription>
          </DialogHeader>

          {cleanupLoading ? (
            <div className="py-8 text-center text-muted-foreground">Tekshirilmoqda...</div>
          ) : cleanupPreview?.total === 0 ? (
            <div className="py-6 text-center text-green-600 font-medium">
              Noto'g'ri yozuvlar topilmadi. Baza toza!
            </div>
          ) : cleanupPreview ? (
            <div className="space-y-4">
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-sm">
                Jami <strong className="text-red-600">{cleanupPreview.total} ta</strong> noto'g'ri yozuv topildi:
              </div>
              <div className="border rounded-md overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="text-xs">
                      <TableHead>O'quvchi</TableHead>
                      <TableHead>Boshlanish</TableHead>
                      <TableHead className="text-center">Yozuvlar</TableHead>
                      <TableHead className="text-center text-green-600">Kelgan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {cleanupPreview.rows?.map((r: any) => (
                      <TableRow key={r.studentId}>
                        <TableCell className="text-sm font-medium">{r.fullName}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{r.startDate}</TableCell>
                        <TableCell className="text-center text-sm text-red-600">{r.count}</TableCell>
                        <TableCell className="text-center text-sm text-green-600">{r.presentCount}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <p className="text-xs text-muted-foreground">
                O'chirilgandan so'ng davomad kunlari avtomatik kamaytiriladi.
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setCleanupOpen(false)}>Bekor qilish</Button>
                <Button variant="destructive" onClick={handleRunCleanup} disabled={cleanupRunning}>
                  {cleanupRunning ? "O'chirilmoqda..." : `${cleanupPreview.total} ta yozuvni o'chirish`}
                </Button>
              </div>
            </div>
          ) : null}

          {cleanupPreview?.total === 0 && (
            <div className="flex justify-end">
              <Button variant="outline" onClick={() => setCleanupOpen(false)}>Yopish</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Tabs defaultValue="davomat" className="space-y-4">
        <TabsList>
          <TabsTrigger value="davomat" className="gap-2"><CalendarCheck className="h-4 w-4" /> Davomat</TabsTrigger>
          <TabsTrigger value="qarzdorlik" className="gap-2"><TrendingUp className="h-4 w-4" /> Oylik Qarzdorlik</TabsTrigger>
        </TabsList>

        <TabsContent value="davomat" className="space-y-4">
      <div className="flex flex-col md:flex-row gap-4 p-4 border rounded-md bg-card">
        <div className="flex-1 space-y-2">
          <Label>
            Sana
            {groupMinStartDate && (
              <span className="ml-2 text-xs text-muted-foreground font-normal">
                (boshlanish: {groupMinStartDate})
              </span>
            )}
          </Label>
          <Input
            type="date"
            value={date}
            min={groupMinStartDate || undefined}
            onChange={(e) => { setDate(e.target.value); setRecords({}); }}
          />
          {isWeekend(date) && (
            <p className="text-xs text-destructive flex items-center gap-1">
              <AlertCircle className="h-3 w-3" />
              Dam olish kuni (shanba/yakshanba) — davomat saqlab bo'lmaydi
            </p>
          )}
        </div>
        <div className="flex-1 space-y-2">
          <Label>O'qituvchi</Label>
          <Select value={teacherId} onValueChange={(val) => { setTeacherId(val); setRecords({}); setGroupMinStartDate(""); }}>
            <SelectTrigger>
              <SelectValue placeholder="O'qituvchini tanlang" />
            </SelectTrigger>
            <SelectContent>
              {teachers?.data.map((t) => (
                <SelectItem key={t.id} value={t.id.toString()}>{t.fullName}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex-1 space-y-2">
          <Label>Smena</Label>
          <Select value={shift} onValueChange={(val) => { setShift(val); setRecords({}); setGroupMinStartDate(""); }}>
            <SelectTrigger>
              <SelectValue placeholder="Smenani tanlang" />
            </SelectTrigger>
            <SelectContent>
              {shiftsToShow.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {teacherId && shift && date ? (
        <div className="border rounded-md bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>O'quvchi F.I.Sh</TableHead>
                <TableHead className="text-center w-[400px]">Holat</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-4 w-[200px]" /></TableCell>
                    <TableCell><Skeleton className="h-8 w-[300px] mx-auto" /></TableCell>
                  </TableRow>
                ))
              ) : attendanceData && attendanceData.length > 0 ? (
                attendanceData.map((item) => (
                  <TableRow key={item.studentId}>
                    <TableCell className="font-medium">
                      <div>{item.studentName}</div>
                      {item.startDate && (
                        <div className="text-xs text-muted-foreground mt-0.5">
                          Boshlanish: {item.startDate}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <RadioGroup 
                        value={records[item.studentId] || "absent"} 
                        onValueChange={(val: any) => handleStatusChange(item.studentId, val)}
                        className="flex justify-center gap-6"
                      >
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="present" id={`present-${item.studentId}`} />
                          <Label htmlFor={`present-${item.studentId}`} className="text-green-600 cursor-pointer">Keldi</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="excused" id={`excused-${item.studentId}`} />
                          <Label htmlFor={`excused-${item.studentId}`} className="text-yellow-600 cursor-pointer">Sababli</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="absent" id={`absent-${item.studentId}`} />
                          <Label htmlFor={`absent-${item.studentId}`} className="text-destructive cursor-pointer">Sababsiz</Label>
                        </div>
                      </RadioGroup>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={2} className="h-32 text-center">
                    <div className="flex flex-col items-center justify-center text-muted-foreground">
                      <CalendarCheck className="h-8 w-8 mb-2 opacity-50" />
                      <p>Ushbu smena uchun o'quvchilar topilmadi</p>
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          {attendanceData && attendanceData.length > 0 && (
            <div className="p-4 border-t flex justify-end">
              <Button onClick={handleSave} disabled={saveAttendance.isPending} className="w-[150px]">
                <Save className="mr-2 h-4 w-4" /> Saqlash
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center h-64 border rounded-md border-dashed text-muted-foreground">
          <CalendarCheck className="h-12 w-12 mb-4 opacity-20" />
          <p>Davomatni ko'rish uchun sana, o'qituvchi va smenani tanlang</p>
        </div>
      )}
        </TabsContent>

        <TabsContent value="qarzdorlik" className="space-y-4">
          <div className="flex flex-col md:flex-row gap-4 p-4 border rounded-md bg-card">
            <div className="flex-1 space-y-2">
              <Label>Oy</Label>
              <Input type="month" value={debtMonth} max={currentMonth}
                onChange={(e) => setDebtMonth(e.target.value)} />
            </div>
            <div className="flex-1 space-y-2">
              <Label>O'qituvchi</Label>
              <Select value={debtTeacherId} onValueChange={setDebtTeacherId}>
                <SelectTrigger><SelectValue placeholder="O'qituvchini tanlang" /></SelectTrigger>
                <SelectContent>
                  {teachers?.data.map((t) => (
                    <SelectItem key={t.id} value={t.id.toString()}>{t.fullName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex-1 space-y-2">
              <Label>Smena</Label>
              <Select value={debtShift} onValueChange={setDebtShift}>
                <SelectTrigger><SelectValue placeholder="Smenani tanlang" /></SelectTrigger>
                <SelectContent>
                  {shiftsToShow.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {debtTeacherId && debtShift && debtMonth ? (
            <div className="border rounded-md bg-card">
              {isDebtLoading ? (
                <div className="p-4 space-y-2">
                  {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
                </div>
              ) : debtData && debtData.students.length > 0 ? (
                <>
                  <div className="px-4 py-3 border-b bg-muted/30 flex flex-wrap gap-3 items-center">
                    <span className="text-sm font-medium">
                      {(() => { const [y, m] = debtMonth.split("-").map(Number); return `${UZBEK_MONTHS[m-1]} ${y}`; })()}
                    </span>
                    <Badge variant="outline" className="text-xs">
                      {debtData.classDaysInMonth} ish kuni (Du–Ju)
                    </Badge>
                    <Badge variant="secondary" className="text-xs">
                      {debtData.students.length} o'quvchi
                    </Badge>
                    <Badge variant="outline" className="text-xs text-red-600 border-red-200">
                      Jami qarz: {debtData.students.reduce((s, st) => s + Math.max(0, -st.balance), 0).toLocaleString("uz-UZ")} so'm
                    </Badge>
                    <div className="ml-auto">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleSyncDebt}
                        disabled={isSyncing}
                        className="text-xs gap-1"
                        title="Davomat asosida hisoblangan qarzni o'quvchilar jadvalidagi qarz bilan sinxronlashtiradi"
                      >
                        <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin" : ""}`} />
                        {isSyncing ? "Yangilanmoqda..." : "Qarzni sinxronlashtirish"}
                      </Button>
                    </div>
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>O'quvchi</TableHead>
                        <TableHead className="text-center">Hafta kuni</TableHead>
                        <TableHead className="text-center">Oylik to'lov</TableHead>
                        <TableHead className="text-center">Kunlik tarif</TableHead>
                        <TableHead className="text-center" title="Shu oyda kelgan kun soni">Bu oy</TableHead>
                        <TableHead className="text-center" title="Jami barcha vaqt uchun kelgan kunlar">Jami kelgan</TableHead>
                        <TableHead className="text-center" title="Jami kelgan kun × kunlik tarif">Hisoblangan</TableHead>
                        <TableHead className="text-center">To'langan</TableHead>
                        <TableHead className="text-center" title="Boshlang'ich balans + To'langan − Hisoblangan">Balans</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {debtData.students.map((st: any) => (
                        <TableRow key={st.studentId}>
                          <TableCell className="font-medium">{st.studentName}</TableCell>
                          <TableCell className="text-center">
                            <Badge variant="outline" className="text-xs">{st.weeklyDays} kun/hafta</Badge>
                          </TableCell>
                          <TableCell className="text-center text-sm">
                            {st.monthlyFee.toLocaleString("uz-UZ")}
                          </TableCell>
                          <TableCell className="text-center text-sm">
                            {st.dailyRate.toLocaleString("uz-UZ")}
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge variant={st.attendedDays > 0 ? "default" : "secondary"} className="text-xs">
                              {st.attendedDays} kun
                            </Badge>
                          </TableCell>
                          <TableCell className="text-center text-sm font-medium">
                            {(st.totalPresentDays ?? st.attendedDays)} kun
                          </TableCell>
                          <TableCell className="text-center text-sm font-medium">
                            {st.totalOwed.toLocaleString("uz-UZ")}
                          </TableCell>
                          <TableCell className="text-center text-sm text-green-600">
                            {st.totalPaid.toLocaleString("uz-UZ")}
                            {st.openingBalance !== 0 && (
                              <span className="block text-xs text-blue-500" title="Boshlang'ich balans">
                                +{st.openingBalance.toLocaleString("uz-UZ")} kirish
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge
                              variant={st.balance >= 0 ? "outline" : "destructive"}
                              className={`text-xs font-semibold ${st.balance >= 0 ? "text-green-600 border-green-300" : ""}`}
                            >
                              {st.balance >= 0 ? "+" : ""}{st.balance.toLocaleString("uz-UZ")}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <div className="px-4 py-2 border-t bg-muted/20 text-xs text-muted-foreground flex items-center gap-1">
                    <AlertCircle className="h-3 w-3" />
                    Balans = Boshlang'ich + Jami to'lovlar − (Jami kelgan kun × Kunlik tarif). "Bu oy" ustuni faqat ma'lumot uchun.
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center justify-center h-40 text-muted-foreground text-sm">
                  <TrendingUp className="h-8 w-8 mb-2 opacity-30" />
                  <p>Ushbu smena uchun o'quvchilar topilmadi</p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-64 border rounded-md border-dashed text-muted-foreground">
              <TrendingUp className="h-12 w-12 mb-4 opacity-20" />
              <p>Oylik qarzdorlikni ko'rish uchun oy, o'qituvchi va smenani tanlang</p>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={quickOpen} onOpenChange={setQuickOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogDescription className="sr-only">Davomad ma'lumotlari</DialogDescription>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="h-5 w-5 text-yellow-500" />
              Tez davomat — qilinmagan kunlar
            </DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-3 gap-3 shrink-0">
            <div className="space-y-1">
              <Label>Oy</Label>
              <Input
                type="month"
                value={quickMonth}
                max={currentMonth}
                onChange={(e) => { setQuickMonth(e.target.value); setSelectedDays(new Set()); }}
              />
            </div>
            <div className="space-y-1">
              <Label>O'qituvchi</Label>
              <Select value={quickTeacherId} onValueChange={(v) => { setQuickTeacherId(v); setSelectedDays(new Set()); }}>
                <SelectTrigger><SelectValue placeholder="Tanlang" /></SelectTrigger>
                <SelectContent>
                  {teachers?.data.map((t) => (
                    <SelectItem key={t.id} value={t.id.toString()}>{t.fullName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Smena</Label>
              <Select value={quickShift} onValueChange={(v) => { setQuickShift(v); setSelectedDays(new Set()); }}>
                <SelectTrigger><SelectValue placeholder="Tanlang" /></SelectTrigger>
                <SelectContent>
                  {shiftsToShow.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {quickTeacherId && quickShift && quickMonth && (
            <div className="space-y-1 shrink-0">
              <Label>Holat (barcha kunlar uchun)</Label>
              <RadioGroup
                value={defaultStatus}
                onValueChange={(v: any) => setDefaultStatus(v)}
                className="flex gap-6"
              >
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="present" id="qs-present" />
                  <Label htmlFor="qs-present" className="text-green-600 cursor-pointer">Keldi</Label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="excused" id="qs-excused" />
                  <Label htmlFor="qs-excused" className="text-yellow-600 cursor-pointer">Sababli</Label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="absent" id="qs-absent" />
                  <Label htmlFor="qs-absent" className="text-destructive cursor-pointer">Sababsiz</Label>
                </div>
              </RadioGroup>
            </div>
          )}

          <div className="flex-1 overflow-y-auto border rounded-md min-h-0">
            {!quickTeacherId || !quickShift ? (
              <div className="flex flex-col items-center justify-center h-40 text-muted-foreground text-sm">
                <CalendarCheck className="h-8 w-8 mb-2 opacity-30" />
                <p>O'qituvchi va smenani tanlang</p>
              </div>
            ) : isMissingLoading ? (
              <div className="p-4 space-y-2">
                {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
              </div>
            ) : !missingData || missingData.missingDays.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 text-muted-foreground text-sm">
                <CheckSquare className="h-8 w-8 mb-2 text-green-500 opacity-70" />
                <p className="font-medium text-green-600">Barcha kunlar to'ldirilgan!</p>
                <p className="text-xs mt-1">{monthLabel} oyi uchun davomat yozuvlari mavjud</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between px-4 py-2 border-b bg-muted/30 sticky top-0">
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={toggleAll} className="h-7 px-2 text-xs gap-1">
                      {selectedDays.size === missingData.missingDays.length
                        ? <><Square className="h-3 w-3" /> Barchasini olish</>
                        : <><CheckSquare className="h-3 w-3" /> Barchasini tanlash</>}
                    </Button>
                    <Badge variant="secondary">{missingData.missingDays.length} kun qilinmagan</Badge>
                    <Badge variant="outline" className="text-xs">{missingData.studentCount} o'quvchi</Badge>
                    {missingData.minStartDate && (
                      <Badge variant="outline" className="text-xs text-blue-600 border-blue-200">
                        Boshlanish: {missingData.minStartDate}
                      </Badge>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground">{selectedDays.size} ta tanlandi</span>
                </div>
                <div className="divide-y">
                  {missingData.missingDays.map((day) => {
                    const [, , dd] = day.split("-");
                    const weekday = getWeekdayUz(day);
                    const isSelected = selectedDays.has(day);
                    return (
                      <label
                        key={day}
                        className={`flex items-center gap-3 px-4 py-2 cursor-pointer transition-colors hover:bg-muted/40 ${isSelected ? "bg-primary/5" : ""}`}
                      >
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => toggleDay(day)}
                        />
                        <span className="font-mono text-sm w-8 text-center text-muted-foreground">{dd}</span>
                        <span className="text-sm font-medium">{weekday}</span>
                        <span className="text-xs text-muted-foreground">{day}</span>
                        {isSelected && (
                          <Badge variant="secondary" className="ml-auto text-xs py-0">
                            {defaultStatus === "present" ? "Keldi" : defaultStatus === "excused" ? "Sababli" : "Sababsiz"}
                          </Badge>
                        )}
                      </label>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="flex justify-between items-center shrink-0 pt-1">
            <p className="text-xs text-muted-foreground">
              {selectedDays.size > 0 && missingData
                ? `${selectedDays.size} kun × ${missingData.studentCount} o'quvchi = ${selectedDays.size * missingData.studentCount} yozuv saqlanadi`
                : "Kunlarni belgilang va saqlang"}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setQuickOpen(false)}>Bekor qilish</Button>
              <Button
                onClick={handleBulkSave}
                disabled={bulkSaveAttendance.isPending || selectedDays.size === 0}
                className="gap-2"
              >
                <Save className="h-4 w-4" />
                {bulkSaveAttendance.isPending ? "Saqlanmoqda..." : `${selectedDays.size} kun saqlash`}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
