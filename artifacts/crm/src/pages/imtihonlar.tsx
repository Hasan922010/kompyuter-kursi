import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetStudents } from "@workspace/api-client-react";
import { Plus, Pencil, Trash2, ClipboardList, Search, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";

const examSchema = z.object({
  studentId: z.coerce.number().min(1, "O'quvchini tanlang"),
  title: z.string().min(1, "Sarlavha majburiy"),
  date: z.string().min(1, "Sana majburiy"),
  maxScore: z.coerce.number().min(1, "Maksimal ball kiriting"),
  score: z.coerce.number().min(0, "Ball kiriting"),
  notes: z.string().optional(),
});
type ExamForm = z.infer<typeof examSchema>;

const fetchExams = async (search?: string, studentId?: number) => {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (studentId) params.set("studentId", String(studentId));
  const res = await fetch(`/api/exams?${params}`, { credentials: "include" });
  return res.json();
};

function getGrade(pct: number) {
  if (pct >= 90) return { label: "A'lo", color: "bg-green-500" };
  if (pct >= 75) return { label: "Yaxshi", color: "bg-blue-500" };
  if (pct >= 60) return { label: "Qoniqarli", color: "bg-yellow-500" };
  return { label: "Qoniqarsiz", color: "bg-red-500" };
}

export default function Imtihonlar() {
  const [search, setSearch] = useState("");
  const [studentFilter, setStudentFilter] = useState<string>("all");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const studentId = studentFilter !== "all" ? Number(studentFilter) : undefined;
  const { data, isLoading } = useQuery({ queryKey: ["exams", search, studentId], queryFn: () => fetchExams(search, studentId) });
  const { data: studentsData } = useGetStudents({ limit: 200, status: "active" });

  const form = useForm<ExamForm>({
    resolver: zodResolver(examSchema),
    defaultValues: { studentId: 0, title: "", date: new Date().toISOString().split("T")[0], maxScore: 100, score: 0, notes: "" },
  });

  const createMutation = useMutation({
    mutationFn: async (data: ExamForm) => {
      const res = await fetch("/api/exams", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(data) });
      if (!res.ok) throw new Error((await res.json()).error);
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["exams"] }); setOpen(false); form.reset(); toast({ title: "Imtihon qo'shildi" }); },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: ExamForm }) => {
      const res = await fetch(`/api/exams/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(data) });
      if (!res.ok) throw new Error((await res.json()).error);
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["exams"] }); setOpen(false); setEditing(null); form.reset(); toast({ title: "Saqlandi" }); },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => { await fetch(`/api/exams/${id}`, { method: "DELETE", credentials: "include" }); },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["exams"] }); toast({ title: "O'chirildi" }); },
  });

  const handleEdit = (e: any) => {
    setEditing(e);
    form.reset({ studentId: e.studentId, title: e.title, date: e.date, maxScore: e.maxScore, score: e.score, notes: e.notes || "" });
    setOpen(true);
  };

  const onSubmit = (d: ExamForm) => {
    if (editing) updateMutation.mutate({ id: editing.id, data: d });
    else createMutation.mutate(d);
  };

  const exams = data?.data || [];
  const avgPct = exams.length > 0 ? Math.round(exams.reduce((s: number, e: any) => s + e.percentage, 0) / exams.length) : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><ClipboardList className="h-6 w-6" />Imtihon va Baholash</h1>
          <p className="text-muted-foreground text-sm mt-1">O'quvchilarning imtihon natijalari</p>
        </div>
        <Button onClick={() => { setEditing(null); form.reset({ studentId: 0, title: "", date: new Date().toISOString().split("T")[0], maxScore: 100, score: 0, notes: "" }); setOpen(true); }} className="gap-2">
          <Plus className="h-4 w-4" />Imtihon qo'shish
        </Button>
      </div>

      {exams.length > 0 && (
        <div className="grid grid-cols-3 gap-4">
          <div className="border rounded-lg p-4 bg-card">
            <p className="text-sm text-muted-foreground">Jami imtihonlar</p>
            <p className="text-2xl font-bold">{exams.length}</p>
          </div>
          <div className="border rounded-lg p-4 bg-card">
            <p className="text-sm text-muted-foreground">O'rtacha ball</p>
            <p className="text-2xl font-bold">{avgPct}%</p>
          </div>
          <div className="border rounded-lg p-4 bg-card">
            <p className="text-sm text-muted-foreground">A'lo natija</p>
            <p className="text-2xl font-bold">{exams.filter((e: any) => e.percentage >= 90).length} ta</p>
          </div>
        </div>
      )}

      <div className="flex gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-muted-foreground" />
          <Input placeholder="Imtihon sarlavhasi bo'yicha qidirish..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={studentFilter} onValueChange={setStudentFilter}>
          <SelectTrigger className="w-[220px]"><SelectValue placeholder="O'quvchi" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Barcha o'quvchilar</SelectItem>
            {studentsData?.data?.map((s: any) => <SelectItem key={s.id} value={s.id.toString()}>{s.fullName}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="border rounded-md overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>O'quvchi</TableHead>
              <TableHead>Imtihon</TableHead>
              <TableHead>Sana</TableHead>
              <TableHead className="text-center">Ball</TableHead>
              <TableHead className="text-center">Foiz</TableHead>
              <TableHead className="text-center">Baho</TableHead>
              <TableHead className="text-right">Amallar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 7 }).map((_, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}
                </TableRow>
              ))
            ) : exams.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-10">
                <Trophy className="h-8 w-8 mx-auto mb-2 opacity-30" />
                Imtihon natijalari yo'q
              </TableCell></TableRow>
            ) : (
              exams.map((e: any) => {
                const grade = getGrade(e.percentage);
                return (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">{e.studentName}</TableCell>
                    <TableCell>{e.title}</TableCell>
                    <TableCell>{e.date}</TableCell>
                    <TableCell className="text-center">{e.score} / {e.maxScore}</TableCell>
                    <TableCell className="text-center">
                      <div className="flex items-center gap-2">
                        <Progress value={e.percentage} className="h-2 flex-1" />
                        <span className="text-xs font-medium w-8">{e.percentage}%</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge className={`${grade.color} text-white text-xs`}>{grade.label}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => handleEdit(e)}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" className="text-destructive" onClick={() => confirm("O'chirilsinmi?") && deleteMutation.mutate(e.id)}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editing ? "Imtihonni tahrirlash" : "Yangi imtihon natijasi"}</DialogTitle><DialogDescription className="sr-only">Imtihon ma'lumotlarini kiriting</DialogDescription></DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField control={form.control} name="studentId" render={({ field }) => (
                <FormItem><FormLabel>O'quvchi</FormLabel><Select onValueChange={v => field.onChange(Number(v))} value={field.value?.toString()}>
                  <FormControl><SelectTrigger><SelectValue placeholder="Tanlang" /></SelectTrigger></FormControl>
                  <SelectContent>{studentsData?.data?.map((s: any) => <SelectItem key={s.id} value={s.id.toString()}>{s.fullName}</SelectItem>)}</SelectContent>
                </Select><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="title" render={({ field }) => (
                <FormItem><FormLabel>Imtihon sarlavhasi</FormLabel><FormControl><Input placeholder="Masalan: 1-oraliq nazorat" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="date" render={({ field }) => (
                <FormItem><FormLabel>Sana</FormLabel><FormControl><Input type="date" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <div className="grid grid-cols-2 gap-3">
                <FormField control={form.control} name="maxScore" render={({ field }) => (
                  <FormItem><FormLabel>Maksimal ball</FormLabel><FormControl><Input type="number" min={1} {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="score" render={({ field }) => (
                  <FormItem><FormLabel>Olingan ball</FormLabel><FormControl><Input type="number" min={0} {...field} /></FormControl><FormMessage /></FormItem>
                )} />
              </div>
              <FormField control={form.control} name="notes" render={({ field }) => (
                <FormItem><FormLabel>Izoh (ixtiyoriy)</FormLabel><FormControl><Textarea placeholder="Qo'shimcha izoh..." {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>Bekor</Button>
                <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>Saqlash</Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
