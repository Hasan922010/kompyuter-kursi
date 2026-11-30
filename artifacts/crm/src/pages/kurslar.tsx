import { useState } from "react";
import { useGetCourses, useCreateCourse, useUpdateCourse, useDeleteCourse, getGetCoursesQueryKey, useGetSettings } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Search, BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { formatMoney } from "@/lib/utils";
import { MoneyInput } from "@/components/MoneyInput";

const courseSchema = z.object({
  name: z.string().min(1, "Kurs nomi majburiy"),
  duration: z.string().min(1, "Muddati majburiy"),
  monthlyFee: z.coerce.number().min(0, "Oylik to'lov manfiy bo'lishi mumkin emas"),
  teacherId: z.coerce.number().optional(),
  shift: z.string().min(1, "Smena majburiy"),
  note: z.string().optional(),
});

type CourseFormValues = z.infer<typeof courseSchema>;

export default function Kurslar() {
  const [search, setSearch] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<any>(null);
  
  const { data: coursesData, isLoading } = useGetCourses({ search });
  const { data: settingsData } = useGetSettings();
  const createCourse = useCreateCourse();
  const updateCourse = useUpdateCourse();
  const deleteCourse = useDeleteCourse();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const shifts: string[] = (settingsData as any)?.shifts ?? ["Ertalab (08:00-12:00)", "Abet (13:00-17:00)", "Kechki (18:00-20:00)"];

  const form = useForm<CourseFormValues>({
    resolver: zodResolver(courseSchema),
    defaultValues: {
      name: "",
      duration: "",
      monthlyFee: 0,
      shift: "",
      note: "",
    },
  });

  const onSubmit = (data: CourseFormValues) => {
    if (editingCourse) {
      updateCourse.mutate(
        { id: editingCourse.id, data },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetCoursesQueryKey() });
            setIsDialogOpen(false);
            setEditingCourse(null);
            form.reset();
            toast({ title: "Muvaffaqiyatli saqlandi" });
          },
          onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
        }
      );
    } else {
      createCourse.mutate(
        { data },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetCoursesQueryKey() });
            setIsDialogOpen(false);
            form.reset();
            toast({ title: "Muvaffaqiyatli qo'shildi" });
          },
          onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
        }
      );
    }
  };

  const handleEdit = (course: any) => {
    setEditingCourse(course);
    form.reset({
      name: course.name,
      duration: course.duration,
      monthlyFee: course.monthlyFee,
      teacherId: course.teacherId,
      shift: course.shift,
      note: course.note || "",
    });
    setIsDialogOpen(true);
  };

  const handleDelete = (id: number) => {
    if (confirm("Haqiqatan ham ushbu kursni o'chirmoqchimisiz?")) {
      deleteCourse.mutate(
        { id },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetCoursesQueryKey() });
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between gap-4 items-start sm:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Kurslar</h1>
          <p className="text-muted-foreground">O'quv markazidagi barcha kurslarni boshqarish.</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if(!open) { setEditingCourse(null); form.reset(); } }}>
          <DialogTrigger asChild>
            <Button><Plus className="mr-2 h-4 w-4" /> Yangi kurs</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editingCourse ? "Kursni tahrirlash" : "Yangi kurs qo'shish"}</DialogTitle>
              <DialogDescription className="sr-only">Kurs ma'lumotlarini kiriting</DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem><FormLabel>Kurs nomi</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="duration" render={({ field }) => (
                  <FormItem><FormLabel>Muddati</FormLabel><FormControl><Input placeholder="Masalan: 3 oy" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="monthlyFee" render={({ field }) => (
                  <FormItem><FormLabel>Oylik to'lov (UZS)</FormLabel><FormControl><MoneyInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="shift" render={({ field }) => (
                  <FormItem><FormLabel>Smena</FormLabel><Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl><SelectTrigger><SelectValue placeholder="Smenani tanlang" /></SelectTrigger></FormControl>
                    <SelectContent>
                      {shifts.map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="note" render={({ field }) => (
                  <FormItem><FormLabel>Izoh</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <div className="flex justify-end pt-4">
                  <Button type="submit" disabled={createCourse.isPending || updateCourse.isPending}>Saqlash</Button>
                </div>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex items-center gap-2 max-w-sm">
        <Search className="h-4 w-4 text-muted-foreground" />
        <Input placeholder="Kurs nomini qidirish..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div className="border rounded-md">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Kurs nomi</TableHead>
              <TableHead>Muddati</TableHead>
              <TableHead>Oylik to'lov</TableHead>
              <TableHead>O'qituvchi</TableHead>
              <TableHead>Smena</TableHead>
              <TableHead>O'quvchilar soni</TableHead>
              <TableHead className="text-right">Amallar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-[150px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[80px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[120px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[50px]" /></TableCell>
                  <TableCell><Skeleton className="h-8 w-16 ml-auto" /></TableCell>
                </TableRow>
              ))
            ) : coursesData?.data && coursesData.data.length > 0 ? (
              coursesData.data.map((course) => (
                <TableRow key={course.id}>
                  <TableCell className="font-medium">{course.name}</TableCell>
                  <TableCell>{course.duration}</TableCell>
                  <TableCell>{formatMoney(course.monthlyFee)}</TableCell>
                  <TableCell>{course.teacherName || "-"}</TableCell>
                  <TableCell>{course.shift}</TableCell>
                  <TableCell>{course.studentCount || 0}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" onClick={() => handleEdit(course)}><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="text-destructive" onClick={() => handleDelete(course.id)}><Trash2 className="h-4 w-4" /></Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center">
                  <div className="flex flex-col items-center justify-center text-muted-foreground">
                    <BookOpen className="h-8 w-8 mb-2 opacity-50" />
                    <p>Kurslar topilmadi</p>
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
