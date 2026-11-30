import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetTeachers, useGetCourses, useGetSettings } from "@workspace/api-client-react";
import { Plus, Pencil, Trash2, Users, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

const SCHEDULE_OPTS = [
  { value: "1,2,3,4,5", label: "Du–Ju (5 kun)" },
  { value: "1,3,5", label: "Du / Chor / Jum" },
  { value: "2,4,5", label: "Ses / Pay / Jum" },
  { value: "1,2,3", label: "Du / Se / Ch" },
  { value: "3,4,5", label: "Ch / Pa / Ju" },
];

const groupSchema = z.object({
  name: z.string().min(1, "Nomi majburiy"),
  teacherId: z.coerce.number().min(1, "O'qituvchini tanlang"),
  courseId: z.coerce.number().min(1, "Kursni tanlang"),
  shift: z.string().min(1, "Smenani tanlang"),
  scheduleDays: z.string().optional(),
  status: z.enum(["active", "inactive"]),
});
type GroupForm = z.infer<typeof groupSchema>;

const fetchGroups = async (search?: string) => {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  const res = await fetch(`/api/groups?${params}`, { credentials: "include" });
  return res.json();
};

export default function Guruhlar() {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({ queryKey: ["groups", search], queryFn: () => fetchGroups(search) });
  const { data: teachersData } = useGetTeachers({ limit: 100 });
  const { data: coursesData } = useGetCourses();
  const { data: settings } = useGetSettings();

  const shiftsToShow = settings?.shifts?.length
    ? settings.shifts
    : ["08:00-10:00", "10:00-12:00", "13:00-15:00", "15:00-17:00"];

  const form = useForm<GroupForm>({
    resolver: zodResolver(groupSchema),
    defaultValues: { name: "", teacherId: 0, courseId: 0, shift: "", scheduleDays: "1,2,3,4,5", status: "active" },
  });

  const createMutation = useMutation({
    mutationFn: async (data: GroupForm) => {
      const res = await fetch("/api/groups", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(data) });
      if (!res.ok) throw new Error((await res.json()).error);
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["groups"] }); setOpen(false); form.reset(); toast({ title: "Guruh qo'shildi" }); },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: GroupForm }) => {
      const res = await fetch(`/api/groups/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(data) });
      if (!res.ok) throw new Error((await res.json()).error);
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["groups"] }); setOpen(false); setEditing(null); form.reset(); toast({ title: "Saqlandi" }); },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await fetch(`/api/groups/${id}`, { method: "DELETE", credentials: "include" });
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["groups"] }); toast({ title: "O'chirildi" }); },
  });

  const handleEdit = (g: any) => {
    setEditing(g);
    form.reset({ name: g.name, teacherId: g.teacherId, courseId: g.courseId, shift: g.shift, scheduleDays: g.scheduleDays || "1,2,3,4,5", status: g.status || "active" });
    setOpen(true);
  };

  const onSubmit = (d: GroupForm) => {
    if (editing) updateMutation.mutate({ id: editing.id, data: d });
    else createMutation.mutate(d);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Users className="h-6 w-6" />Guruhlar</h1>
          <p className="text-muted-foreground text-sm mt-1">O'qituvchi va smena asosida guruhlarni boshqaring</p>
        </div>
        <Button onClick={() => { setEditing(null); form.reset({ name: "", teacherId: 0, courseId: 0, shift: "", scheduleDays: "1,2,3,4,5", status: "active" }); setOpen(true); }} className="gap-2">
          <Plus className="h-4 w-4" />Guruh qo'shish
        </Button>
      </div>

      <div className="flex items-center gap-2 max-w-sm">
        <Search className="h-4 w-4 text-muted-foreground" />
        <Input placeholder="Guruh nomini qidirish..." value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      <div className="border rounded-md overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Guruh nomi</TableHead>
              <TableHead>O'qituvchi</TableHead>
              <TableHead>Kurs</TableHead>
              <TableHead>Smena</TableHead>
              <TableHead className="text-center">Jadval</TableHead>
              <TableHead className="text-center">O'quvchilar</TableHead>
              <TableHead>Holati</TableHead>
              <TableHead className="text-right">Amallar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 8 }).map((_, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}
                </TableRow>
              ))
            ) : data?.data?.length === 0 ? (
              <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground py-10">Guruh topilmadi</TableCell></TableRow>
            ) : (
              data?.data?.map((g: any) => {
                const schedOpt = SCHEDULE_OPTS.find(o => o.value === g.scheduleDays);
                return (
                  <TableRow key={g.id}>
                    <TableCell className="font-medium">{g.name}</TableCell>
                    <TableCell>{g.teacherName || "—"}</TableCell>
                    <TableCell>{g.courseName || "—"}</TableCell>
                    <TableCell>{g.shift}</TableCell>
                    <TableCell className="text-center">
                      <Badge variant="outline" className="text-xs">{schedOpt?.label || g.scheduleDays}</Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge variant="secondary">{g.studentCount ?? 0} ta</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={g.status === "active" ? "default" : "secondary"}>{g.status === "active" ? "Faol" : "Nofaol"}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => handleEdit(g)}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" className="text-destructive" onClick={() => confirm("O'chirilsinmi?") && deleteMutation.mutate(g.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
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
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editing ? "Guruhni tahrirlash" : "Yangi guruh"}</DialogTitle><DialogDescription className="sr-only">Guruh ma'lumotlarini kiriting</DialogDescription></DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField control={form.control} name="name" render={({ field }) => (
                <FormItem><FormLabel>Guruh nomi</FormLabel><FormControl><Input placeholder="Masalan: Python-1" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <div className="grid grid-cols-2 gap-3">
                <FormField control={form.control} name="teacherId" render={({ field }) => (
                  <FormItem><FormLabel>O'qituvchi</FormLabel><Select onValueChange={v => field.onChange(Number(v))} value={field.value?.toString()}>
                    <FormControl><SelectTrigger><SelectValue placeholder="Tanlang" /></SelectTrigger></FormControl>
                    <SelectContent>{teachersData?.data?.map((t: any) => <SelectItem key={t.id} value={t.id.toString()}>{t.fullName}</SelectItem>)}</SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="courseId" render={({ field }) => (
                  <FormItem><FormLabel>Kurs</FormLabel><Select onValueChange={v => field.onChange(Number(v))} value={field.value?.toString()}>
                    <FormControl><SelectTrigger><SelectValue placeholder="Tanlang" /></SelectTrigger></FormControl>
                    <SelectContent>{coursesData?.data?.map((c: any) => <SelectItem key={c.id} value={c.id.toString()}>{c.name}</SelectItem>)}</SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="shift" render={({ field }) => (
                  <FormItem><FormLabel>Smena</FormLabel><Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue placeholder="Tanlang" /></SelectTrigger></FormControl>
                    <SelectContent>{shiftsToShow.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="scheduleDays" render={({ field }) => (
                  <FormItem><FormLabel>Jadval</FormLabel><Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>{SCHEDULE_OPTS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="status" render={({ field }) => (
                  <FormItem><FormLabel>Holati</FormLabel><Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent><SelectItem value="active">Faol</SelectItem><SelectItem value="inactive">Nofaol</SelectItem></SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
              </div>
              <div className="flex justify-end gap-2 pt-2">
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
