import { useState, useMemo } from "react";
import { useLocation } from "wouter";
import { 
  useGetStudents, 
  useCreateStudent, 
  useUpdateStudent, 
  useDeleteStudent, 
  useGetCourses, 
  useGetTeachers,
  useGetSettings,
  getGetStudentsQueryKey 
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Search, GraduationCap, Download, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { formatMoney } from "@/lib/utils";
import { MoneyInput } from "@/components/MoneyInput";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";

const studentSchema = z.object({
  fullName: z.string().min(1, "F.I.Sh majburiy"),
  birthDate: z.string().min(1, "Tug'ilgan sana majburiy"),
  phone: z.string().min(1, "Telefon majburiy"),
  extraPhone: z.string().optional(),
  startDate: z.string().min(1, "Boshlangan sana majburiy"),
  courseId: z.coerce.number().min(1, "Kursni tanlang"),
  teacherId: z.coerce.number().min(1, "O'qituvchini tanlang"),
  shift: z.string().min(1, "Smena majburiy"),
  status: z.enum(["active", "stopped", "graduated"]),
  weeklyDays: z.coerce.number().refine(v => v === 3 || v === 5, "3 yoki 5 bo'lishi kerak"),
  scheduleDays: z.string().optional(),
  customMonthlyFee: z.number().min(1, "Narx 0 dan katta bo'lishi kerak").nullish(),
  openingBalance: z.coerce.number().default(0),
});

const SCHEDULE_OPTIONS = [
  { value: "1,3,5", label: "Du / Chor / Jum" },
  { value: "2,4,5", label: "Ses / Pay / Jum" },
  { value: "1,2,3", label: "Du / Se / Ch" },
  { value: "3,4,5", label: "Ch / Pa / Ju" },
];

type StudentFormValues = z.infer<typeof studentSchema>;

export default function Oquvchilar() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("active");
  const [smenaFilter, setSmenaFilter] = useState<string>("all");
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [teacherFilter, setTeacherFilter] = useState<string>("all");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<any>(null);
  const [, navigate] = useLocation();
  
  const { data: studentsData, isLoading } = useGetStudents({ 
    search, 
    status: statusFilter !== "all" ? statusFilter : undefined,
    limit: 1000,
  });
  const { data: coursesData } = useGetCourses();
  const { data: teachersData } = useGetTeachers();
  const { data: settings } = useGetSettings();

  const shiftsToShow = settings?.shifts?.length
    ? settings.shifts
    : ["08:00-10:00", "10:00-12:00", "13:00-15:00", "15:00-17:00"];

  const smenaCounts = useMemo(() => {
    const list = studentsData?.data ?? [];
    const preFiltered = list.filter(s => {
      if (courseFilter !== "all" && String(s.courseId) !== courseFilter) return false;
      if (teacherFilter !== "all" && String(s.teacherId) !== teacherFilter) return false;
      return true;
    });
    const counts: Record<string, number> = { all: preFiltered.length };
    for (const s of preFiltered) {
      if (s.shift) counts[s.shift] = (counts[s.shift] ?? 0) + 1;
    }
    return counts;
  }, [studentsData?.data, courseFilter, teacherFilter]);

  const displayedStudents = useMemo(() => {
    const list = studentsData?.data ?? [];
    const filtered = list.filter(s => {
      if (smenaFilter !== "all" && s.shift !== smenaFilter) return false;
      if (courseFilter !== "all" && String(s.courseId) !== courseFilter) return false;
      if (teacherFilter !== "all" && String(s.teacherId) !== teacherFilter) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      const ai = shiftsToShow.indexOf(a.shift ?? "");
      const bi = shiftsToShow.indexOf(b.shift ?? "");
      const shiftDiff = (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
      if (shiftDiff !== 0) return shiftDiff;
      return a.fullName.localeCompare(b.fullName, "uz");
    });
  }, [studentsData?.data, smenaFilter, courseFilter, teacherFilter, shiftsToShow]);

  const createStudent = useCreateStudent();
  const updateStudent = useUpdateStudent();
  const deleteStudent = useDeleteStudent();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const form = useForm<StudentFormValues>({
    resolver: zodResolver(studentSchema),
    defaultValues: {
      fullName: "",
      birthDate: "",
      phone: "",
      extraPhone: "",
      startDate: new Date().toISOString().split('T')[0],
      courseId: 0,
      teacherId: 0,
      shift: "",
      status: "active",
      weeklyDays: 5,
      scheduleDays: "1,2,3,4,5",
      openingBalance: 0,
    },
  });

  const watchedWeeklyDays = form.watch("weeklyDays");

  const onSubmit = (data: StudentFormValues) => {
    const scheduleDays = data.weeklyDays === 5 ? "1,2,3,4,5" : (data.scheduleDays || "1,3,5");
    const payload = {
      ...data,
      scheduleDays,
      customMonthlyFee: data.customMonthlyFee != null ? data.customMonthlyFee : undefined,
      openingBalance: data.openingBalance ?? 0,
    } as any;
    if (editingStudent) {
      updateStudent.mutate(
        { id: editingStudent.id, data: payload },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetStudentsQueryKey() });
            setIsDialogOpen(false);
            setEditingStudent(null);
            form.reset();
            toast({ title: "Muvaffaqiyatli saqlandi" });
          },
          onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
        }
      );
    } else {
      createStudent.mutate(
        { data: payload },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetStudentsQueryKey() });
            setIsDialogOpen(false);
            form.reset();
            toast({ title: "Muvaffaqiyatli qo'shildi" });
          },
          onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
        }
      );
    }
  };

  const handleEdit = (student: any) => {
    setEditingStudent(student);
    form.reset({
      fullName: student.fullName,
      birthDate: student.birthDate,
      phone: student.phone,
      extraPhone: student.extraPhone || "",
      startDate: student.startDate,
      courseId: student.courseId,
      teacherId: student.teacherId,
      shift: student.shift,
      status: student.status,
      weeklyDays: student.weeklyDays ?? 5,
      scheduleDays: student.scheduleDays ?? (student.weeklyDays === 3 ? "1,3,5" : "1,2,3,4,5"),
      customMonthlyFee: student.customMonthlyFee ?? null,
      openingBalance: student.openingBalance ?? 0,
    });
    setIsDialogOpen(true);
  };

  const handleDelete = (id: number) => {
    if (confirm("Haqiqatan ham ushbu o'quvchini o'chirmoqchimisiz?")) {
      deleteStudent.mutate(
        { id },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetStudentsQueryKey() });
            toast({ title: "Muvaffaqiyatli o'chirildi" });
          },
          onError: (err: any) => {
            const msg = err?.data?.error || "Xatolik yuz berdi";
            toast({ title: msg, variant: "destructive" });
          },
        }
      );
    }
  };


  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'active': return <Badge className="bg-green-500">Faol</Badge>;
      case 'stopped': return <Badge variant="destructive">To'xtatilgan</Badge>;
      case 'graduated': return <Badge className="bg-blue-500">Bitirgan</Badge>;
      default: return <Badge variant="outline">{status}</Badge>;
    }
  };

  const handleExportExcel = () => {
    const a = document.createElement("a");
    a.href = "/api/reports/export/students";
    a.download = "oquvchilar.xlsx";
    a.click();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between gap-4 items-start sm:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">O'quvchilar</h1>
          <p className="text-muted-foreground">Markazdagi barcha o'quvchilarni boshqarish.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={handleExportExcel} className="gap-2">
            <Download className="h-4 w-4" />Excel
          </Button>
          <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if(!open) { setEditingStudent(null); form.reset(); } }}>
          <DialogTrigger asChild>
            <Button><Plus className="mr-2 h-4 w-4" /> Yangi o'quvchi</Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingStudent ? "O'quvchini tahrirlash" : "Yangi o'quvchi qo'shish"}</DialogTitle>
              <DialogDescription className="sr-only">O'quvchi ma'lumotlarini kiriting</DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="grid grid-cols-2 gap-4">
                <FormField control={form.control} name="fullName" render={({ field }) => (
                  <FormItem className="col-span-2 sm:col-span-1"><FormLabel>F.I.Sh</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="birthDate" render={({ field }) => (
                  <FormItem className="col-span-2 sm:col-span-1"><FormLabel>Tug'ilgan sana</FormLabel><FormControl><Input type="date" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="phone" render={({ field }) => (
                  <FormItem className="col-span-2 sm:col-span-1"><FormLabel>Telefon</FormLabel><FormControl><Input placeholder="+998901234567" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="extraPhone" render={({ field }) => (
                  <FormItem className="col-span-2 sm:col-span-1"><FormLabel>Qo'shimcha telefon</FormLabel><FormControl><Input placeholder="+998901234567" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                
                <FormField control={form.control} name="courseId" render={({ field }) => (
                  <FormItem className="col-span-2 sm:col-span-1"><FormLabel>Kurs</FormLabel><Select onValueChange={field.onChange} value={field.value ? field.value.toString() : ""}>
                    <FormControl><SelectTrigger><SelectValue placeholder="Kursni tanlang" /></SelectTrigger></FormControl>
                    <SelectContent>
                      {coursesData?.data.map((c) => <SelectItem key={c.id} value={c.id.toString()}>{c.name}</SelectItem>)}
                    </SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="teacherId" render={({ field }) => (
                  <FormItem className="col-span-2 sm:col-span-1"><FormLabel>O'qituvchi</FormLabel><Select onValueChange={field.onChange} value={field.value ? field.value.toString() : ""}>
                    <FormControl><SelectTrigger><SelectValue placeholder="O'qituvchini tanlang" /></SelectTrigger></FormControl>
                    <SelectContent>
                      {teachersData?.data.map((t) => <SelectItem key={t.id} value={t.id.toString()}>{t.fullName}</SelectItem>)}
                    </SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
                
                <FormField control={form.control} name="shift" render={({ field }) => (
                  <FormItem className="col-span-2 sm:col-span-1"><FormLabel>Smena</FormLabel><Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue placeholder="Smenani tanlang" /></SelectTrigger></FormControl>
                    <SelectContent>
                      {shiftsToShow.map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="startDate" render={({ field }) => (
                  <FormItem className="col-span-2 sm:col-span-1"><FormLabel>Boshlangan sana</FormLabel><FormControl><Input type="date" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                
                <FormField control={form.control} name="status" render={({ field }) => (
                  <FormItem className="col-span-2 sm:col-span-1"><FormLabel>Holati</FormLabel><Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue placeholder="Holatni tanlang" /></SelectTrigger></FormControl>
                    <SelectContent>
                      <SelectItem value="active">Faol</SelectItem>
                      <SelectItem value="stopped">To'xtatilgan</SelectItem>
                      <SelectItem value="graduated">Bitirgan</SelectItem>
                    </SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />

                <FormField control={form.control} name="weeklyDays" render={({ field }) => (
                  <FormItem className="col-span-2 sm:col-span-1">
                    <FormLabel>Haftada dars kunlari</FormLabel>
                    <Select onValueChange={(v) => {
                      field.onChange(Number(v));
                      if (Number(v) === 5) form.setValue("scheduleDays", "1,2,3,4,5");
                      else form.setValue("scheduleDays", "1,3,5");
                    }} value={field.value?.toString()}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Kunlar sonini tanlang" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="5">5 kun (Du-Ju)</SelectItem>
                        <SelectItem value="3">3 kun (haftada 3)</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />

                {watchedWeeklyDays === 3 && (
                  <FormField control={form.control} name="scheduleDays" render={({ field }) => (
                    <FormItem className="col-span-2 sm:col-span-1">
                      <FormLabel>Dars kunlari jadvali</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value ?? "1,3,5"}>
                        <FormControl><SelectTrigger><SelectValue placeholder="Kunlarni tanlang" /></SelectTrigger></FormControl>
                        <SelectContent>
                          {SCHEDULE_OPTIONS.map(opt => (
                            <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                )}

                <FormField control={form.control} name="customMonthlyFee" render={({ field }) => {
                  const selectedCourseId = form.watch("courseId");
                  const selectedCourse = coursesData?.data.find(c => c.id === Number(selectedCourseId));
                  return (
                    <FormItem className="col-span-2">
                      <FormLabel>
                        Individual oylik narx
                        {selectedCourse && (
                          <span className="ml-2 text-muted-foreground font-normal text-xs">
                            (kurs narxi: {formatMoney(Number(selectedCourse.monthlyFee))})
                          </span>
                        )}
                      </FormLabel>
                      <FormControl>
                        <MoneyInput
                          placeholder={selectedCourse ? `Standart: ${formatMoney(Number(selectedCourse.monthlyFee))}` : "Kurs narxi ishlatiladi"}
                          value={field.value ?? 0}
                          onChange={v => field.onChange(v === 0 ? null : v)}
                        />
                      </FormControl>
                      <p className="text-xs text-muted-foreground">Bo'sh qoldirilsa, kurs narxi ishlatiladi</p>
                      <FormMessage />
                    </FormItem>
                  );
                }} />

                <FormField control={form.control} name="openingBalance" render={({ field }) => (
                  <FormItem className="col-span-2">
                    <FormLabel>
                      Boshlang'ich balans
                      <span className="ml-2 text-muted-foreground font-normal text-xs">(ixtiyoriy)</span>
                    </FormLabel>
                    <FormControl>
                      <MoneyInput
                        placeholder="0"
                        value={field.value ?? 0}
                        onChange={v => field.onChange(v)}
                      />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      Musbat = avvaldan to'langan ortiqcha summa (kredit). Manfiy = eski qarz. Masalan: -200000 = 200 000 so'm qarz bilan kelgan.
                    </p>
                    <FormMessage />
                  </FormItem>
                )} />

                <div className="col-span-2 flex justify-end pt-4">
                  <Button type="submit" disabled={createStudent.isPending || updateStudent.isPending}>Saqlash</Button>
                </div>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      {/* Smena count cards */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setSmenaFilter("all")}
          className={`flex flex-col items-center px-4 py-2 rounded-lg border text-sm font-medium transition-colors ${
            smenaFilter === "all"
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-card border-border hover:bg-muted"
          }`}
        >
          <span className="text-lg font-bold leading-none">{isLoading ? "—" : (smenaCounts.all ?? 0)}</span>
          <span className="text-xs mt-0.5 opacity-80">Barchasi</span>
        </button>
        {shiftsToShow.map((shift) => (
          <button
            key={shift}
            onClick={() => setSmenaFilter(shift)}
            className={`flex flex-col items-center px-4 py-2 rounded-lg border text-sm font-medium transition-colors ${
              smenaFilter === shift
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card border-border hover:bg-muted"
            }`}
          >
            <span className="text-lg font-bold leading-none">{isLoading ? "—" : (smenaCounts[shift] ?? 0)}</span>
            <span className="text-xs mt-0.5 opacity-80">{shift}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-muted-foreground flex-shrink-0" />
          <Input placeholder="F.I.Sh yoki telefon bo'yicha qidirish..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select value={courseFilter} onValueChange={setCourseFilter}>
          <SelectTrigger className="w-[170px]">
            <SelectValue placeholder="Kurs" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha kurslar</SelectItem>
            {coursesData?.data.map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={teacherFilter} onValueChange={setTeacherFilter}>
          <SelectTrigger className="w-[170px]">
            <SelectValue placeholder="O'qituvchi" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha o'qituvchilar</SelectItem>
            {teachersData?.data.map((t) => (
              <SelectItem key={t.id} value={String(t.id)}>{t.fullName}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={smenaFilter} onValueChange={setSmenaFilter}>
          <SelectTrigger className="w-[150px]">
            <SelectValue placeholder="Smena" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha smenalar</SelectItem>
            {shiftsToShow.map((s) => (
              <SelectItem key={s} value={s}>{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[150px]">
            <SelectValue placeholder="Holati" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barchasi</SelectItem>
            <SelectItem value="active">Faol</SelectItem>
            <SelectItem value="stopped">To'xtatilgan</SelectItem>
            <SelectItem value="graduated">Bitirgan</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="border rounded-md overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>F.I.Sh</TableHead>
              <TableHead>Telefon</TableHead>
              <TableHead>Kurs / O'qituvchi</TableHead>
              <TableHead>Smena</TableHead>
              <TableHead className="text-center">Hafta kuni</TableHead>
              <TableHead>Holati</TableHead>
              <TableHead className="text-right">Balans</TableHead>
              <TableHead className="text-right">Amallar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-[150px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[150px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[80px]" /></TableCell>
                  <TableCell><Skeleton className="h-5 w-[60px] mx-auto rounded-full" /></TableCell>
                  <TableCell><Skeleton className="h-6 w-[80px] rounded-full" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[80px] ml-auto" /></TableCell>
                  <TableCell><Skeleton className="h-8 w-16 ml-auto" /></TableCell>
                </TableRow>
              ))
            ) : displayedStudents.length > 0 ? (
              displayedStudents.map((student) => (
                <TableRow key={student.id}>
                  <TableCell>
                    <div className="font-medium">{student.fullName}</div>
                    <div className="text-xs text-muted-foreground">Yoshi: {student.age}</div>
                  </TableCell>
                  <TableCell>
                    <div>{student.phone}</div>
                    {student.extraPhone && <div className="text-xs text-muted-foreground">{student.extraPhone}</div>}
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{student.courseName}</div>
                    <div className="text-xs text-muted-foreground">{student.teacherName}</div>
                  </TableCell>
                  <TableCell>{student.shift}</TableCell>
                  <TableCell className="text-center">
                    <Badge variant="outline" className="text-xs">{student.weeklyDays ?? 5} kun</Badge>
                  </TableCell>
                  <TableCell>{getStatusBadge(student.status)}</TableCell>
                  <TableCell className="text-right">
                    {(() => {
                      const s = student as any;
                      const tip = `To'langan: ${formatMoney(s.totalPaid)}\nKelgan: ${s.presentDays} kun × ${formatMoney(Math.round(s.dailyRate))} = ${formatMoney(Math.round(s.presentDays * s.dailyRate))}`;
                      if (s.netDebt > 0) return (
                        <span className="text-destructive font-medium cursor-help" title={tip}>
                          −{formatMoney(Math.round(s.netDebt))}
                        </span>
                      );
                      if (s.netCredit > 0) return (
                        <span className="text-blue-600 font-medium cursor-help" title={tip}>
                          +{formatMoney(Math.round(s.netCredit))}
                        </span>
                      );
                      return <span className="text-muted-foreground">—</span>;
                    })()}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" title="Profilni ko'rish" onClick={() => navigate(`/oquvchilar/${student.id}`)}><Eye className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" onClick={() => handleEdit(student)}><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="text-destructive" onClick={() => handleDelete(student.id)}><Trash2 className="h-4 w-4" /></Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={9} className="h-32 text-center">
                  <div className="flex flex-col items-center justify-center text-muted-foreground">
                    <GraduationCap className="h-8 w-8 mb-2 opacity-50" />
                    <p>O'quvchilar topilmadi</p>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
