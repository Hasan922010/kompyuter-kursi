import { useState } from "react";
import {
  useGetTeachers, useCreateTeacher, useUpdateTeacher, useDeleteTeacher,
  getGetTeachersQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Search, Users, Eye, EyeOff, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";

const teacherSchema = z.object({
  fullName: z.string().min(1, "F.I.Sh majburiy"),
  phone: z.string().min(1, "Telefon majburiy"),
  specialty: z.string().min(1, "Mutaxassislik majburiy"),
  status: z.enum(["active", "inactive"]),
  startDate: z.string().optional(),
  note: z.string().optional(),
});

type TeacherFormValues = z.infer<typeof teacherSchema>;

export default function Oqituvchilar() {
  const [search, setSearch] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<any>(null);
  const [deletingTeacher, setDeletingTeacher] = useState<any>(null);

  // Login creation state
  const [createLogin, setCreateLogin] = useState(false);
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // Edit mode: update existing user
  const [userStatus, setUserStatus] = useState<string>("active");
  const [updateLoginUsername, setUpdateLoginUsername] = useState("");
  const [updateLoginPassword, setUpdateLoginPassword] = useState("");
  const [updateConfirmPassword, setUpdateConfirmPassword] = useState("");

  const { data: teachersData, isLoading } = useGetTeachers({ search });
  const createTeacher = useCreateTeacher();
  const updateTeacher = useUpdateTeacher();
  const deleteTeacher = useDeleteTeacher();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { can } = useAuth();

  const form = useForm<TeacherFormValues>({
    resolver: zodResolver(teacherSchema),
    defaultValues: { fullName: "", phone: "", specialty: "", status: "active", startDate: "", note: "" },
  });

  const resetLoginState = () => {
    setCreateLogin(false);
    setLoginUsername("");
    setLoginPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setUserStatus("active");
    setUpdateLoginUsername("");
    setUpdateLoginPassword("");
    setUpdateConfirmPassword("");
  };

  const onSubmit = (data: TeacherFormValues) => {
    if (editingTeacher) {
      const payload: any = { ...data };
      if (editingTeacher.userId) {
        if (updateLoginUsername) payload.loginUsername = updateLoginUsername;
        if (updateLoginPassword) {
          if (updateLoginPassword.length < 6) {
            toast({ title: "Parol kamida 6 ta belgidan iborat bo'lsin", variant: "destructive" });
            return;
          }
          if (updateLoginPassword !== updateConfirmPassword) {
            toast({ title: "Parollar mos kelmaydi", variant: "destructive" });
            return;
          }
          payload.loginPassword = updateLoginPassword;
          payload.confirmPassword = updateConfirmPassword;
        }
        payload.userStatus = userStatus;
      }
      updateTeacher.mutate({ id: editingTeacher.id, data: payload }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTeachersQueryKey() });
          setIsDialogOpen(false);
          setEditingTeacher(null);
          form.reset();
          resetLoginState();
          toast({ title: "Muvaffaqiyatli saqlandi" });
        },
        onError: (err: any) => {
          const msg = err?.data?.error || "Xatolik yuz berdi";
          toast({ title: msg, variant: "destructive" });
        },
      });
    } else {
      if (createLogin) {
        if (!loginUsername) { toast({ title: "Login kiritilmagan", variant: "destructive" }); return; }
        if (!loginPassword || loginPassword.length < 6) {
          toast({ title: "Parol kamida 6 ta belgidan iborat bo'lsin", variant: "destructive" }); return;
        }
        if (loginPassword !== confirmPassword) {
          toast({ title: "Parollar mos kelmaydi", variant: "destructive" }); return;
        }
      }
      const payload: any = {
        ...data,
        ...(createLogin ? { createLogin: true, loginUsername, loginPassword, confirmPassword } : {}),
      };
      createTeacher.mutate({ data: payload }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTeachersQueryKey() });
          setIsDialogOpen(false);
          form.reset();
          resetLoginState();
          toast({ title: "Muvaffaqiyatli qo'shildi" });
        },
        onError: (err: any) => {
          const msg = err?.data?.error || "Xatolik yuz berdi";
          toast({ title: msg, variant: "destructive" });
        },
      });
    }
  };

  const handleEdit = (teacher: any) => {
    setEditingTeacher(teacher);
    form.reset({
      fullName: teacher.fullName,
      phone: teacher.phone,
      specialty: teacher.specialty,
      status: teacher.status,
      startDate: teacher.startDate || "",
      note: teacher.note || "",
    });
    resetLoginState();
    setIsDialogOpen(true);
  };

  const handleDelete = () => {
    if (!deletingTeacher) return;
    deleteTeacher.mutate({ id: deletingTeacher.id }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetTeachersQueryKey() });
        setDeletingTeacher(null);
        toast({ title: "Muvaffaqiyatli o'chirildi" });
      },
      onError: (err: any) => {
        setDeletingTeacher(null);
        const msg = err?.data?.error || "Xatolik yuz berdi";
        toast({ title: msg, variant: "destructive" });
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between gap-4 items-start sm:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">O'qituvchilar</h1>
          <p className="text-muted-foreground">O'quv markazidagi o'qituvchilarni boshqarish.</p>
        </div>
        {can("oqituvchilar", "create") && (
          <Button onClick={() => {
            setEditingTeacher(null);
            form.reset({ fullName: "", phone: "", specialty: "", status: "active", startDate: "", note: "" });
            resetLoginState();
            setIsDialogOpen(true);
          }}>
            <Plus className="mr-2 h-4 w-4" /> Yangi o'qituvchi
          </Button>
        )}
      </div>

      <div className="flex items-center gap-2 max-w-sm">
        <Search className="h-4 w-4 text-muted-foreground" />
        <Input placeholder="F.I.Sh bo'yicha qidirish..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div className="border rounded-md">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>F.I.Sh</TableHead>
              <TableHead>Telefon</TableHead>
              <TableHead>Mutaxassisligi</TableHead>
              <TableHead>O'quvchilar</TableHead>
              <TableHead>Login</TableHead>
              <TableHead>Holati</TableHead>
              <TableHead className="text-right">Amallar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 7 }).map((_, j) => (
                    <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                  ))}
                </TableRow>
              ))
            ) : teachersData?.data && teachersData.data.length > 0 ? (
              teachersData.data.map((teacher: any) => (
                <TableRow key={teacher.id}>
                  <TableCell className="font-medium">{teacher.fullName}</TableCell>
                  <TableCell>{teacher.phone}</TableCell>
                  <TableCell>{teacher.specialty}</TableCell>
                  <TableCell>{teacher.studentCount || 0}</TableCell>
                  <TableCell>
                    {teacher.userId ? (
                      <Badge variant="secondary" className="gap-1">
                        <KeyRound className="h-3 w-3" /> Bor
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground text-sm">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={teacher.status === "active" ? "default" : "secondary"}>
                      {teacher.status === "active" ? "Faol" : "Nofaol"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {can("oqituvchilar", "update") && (
                      <Button variant="ghost" size="icon" onClick={() => handleEdit(teacher)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    {can("oqituvchilar", "delete") && (
                      <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setDeletingTeacher(teacher)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center">
                  <div className="flex flex-col items-center justify-center text-muted-foreground">
                    <Users className="h-8 w-8 mb-2 opacity-50" />
                    <p>O'qituvchilar topilmadi</p>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Teacher Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={(open) => {
        setIsDialogOpen(open);
        if (!open) { setEditingTeacher(null); form.reset(); resetLoginState(); }
      }}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingTeacher ? "O'qituvchini tahrirlash" : "Yangi o'qituvchi qo'shish"}</DialogTitle>
            <DialogDescription className="sr-only">O'qituvchi ma'lumotlarini kiriting</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField control={form.control} name="fullName" render={({ field }) => (
                <FormItem>
                  <FormLabel>F.I.Sh <span className="text-destructive">*</span></FormLabel>
                  <FormControl><Input {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <div className="grid grid-cols-2 gap-4">
                <FormField control={form.control} name="phone" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Telefon <span className="text-destructive">*</span></FormLabel>
                    <FormControl><Input placeholder="+998901234567" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="startDate" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ishga kirgan sana</FormLabel>
                    <FormControl><Input type="date" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              <FormField control={form.control} name="specialty" render={({ field }) => (
                <FormItem>
                  <FormLabel>Mutaxassisligi <span className="text-destructive">*</span></FormLabel>
                  <FormControl><Input placeholder="Masalan: Frontend dasturlash" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="status" render={({ field }) => (
                <FormItem>
                  <FormLabel>Holati</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>
                      <SelectItem value="active">Faol</SelectItem>
                      <SelectItem value="inactive">Nofaol</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="note" render={({ field }) => (
                <FormItem>
                  <FormLabel>Izoh</FormLabel>
                  <FormControl><Input placeholder="Qo'shimcha ma'lumot..." {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />

              {/* LOGIN SECTION */}
              <Separator />
              {editingTeacher ? (
                // Edit mode: show login management if teacher has user
                editingTeacher.userId ? (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-primary" />
                      <Label className="font-medium">Login sozlamalari</Label>
                    </div>
                    <div className="space-y-3 bg-muted/50 p-3 rounded-md">
                      <div>
                        <Label className="text-sm">Loginni o'zgartirish</Label>
                        <Input
                          className="mt-1"
                          placeholder="Bo'sh qoldiring (o'zgartirmaslik)"
                          value={updateLoginUsername}
                          onChange={(e) => setUpdateLoginUsername(e.target.value)}
                        />
                      </div>
                      <div>
                        <Label className="text-sm">Yangi parol</Label>
                        <div className="relative mt-1">
                          <Input
                            type={showPassword ? "text" : "password"}
                            placeholder="Bo'sh qoldiring (o'zgartirmaslik)"
                            value={updateLoginPassword}
                            onChange={(e) => setUpdateLoginPassword(e.target.value)}
                          />
                          <Button type="button" variant="ghost" size="icon"
                            className="absolute right-0 top-0 h-full px-3"
                            onClick={() => setShowPassword(!showPassword)}>
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </Button>
                        </div>
                      </div>
                      {updateLoginPassword && (
                        <div>
                          <Label className="text-sm">Parolni tasdiqlash</Label>
                          <Input
                            className="mt-1"
                            type="password"
                            placeholder="Parolni qayta kiriting"
                            value={updateConfirmPassword}
                            onChange={(e) => setUpdateConfirmPassword(e.target.value)}
                          />
                        </div>
                      )}
                      <div>
                        <Label className="text-sm">Foydalanuvchi holati</Label>
                        <Select value={userStatus} onValueChange={setUserStatus}>
                          <SelectTrigger className="mt-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="active">Faol</SelectItem>
                            <SelectItem value="inactive">Faol emas</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Bu o'qituvchiga login biriktirilmagan.</p>
                )
              ) : (
                // Add mode: create login option
                <div className="space-y-3">
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="createLogin"
                      checked={createLogin}
                      onCheckedChange={(v) => setCreateLogin(!!v)}
                    />
                    <Label htmlFor="createLogin" className="cursor-pointer font-medium">
                      Login va parol yaratish
                    </Label>
                  </div>
                  {createLogin && (
                    <div className="space-y-3 bg-muted/50 p-3 rounded-md">
                      <div>
                        <Label className="text-sm">Login <span className="text-destructive">*</span></Label>
                        <Input
                          className="mt-1"
                          placeholder="login123"
                          value={loginUsername}
                          onChange={(e) => setLoginUsername(e.target.value)}
                          autoComplete="off"
                        />
                      </div>
                      <div>
                        <Label className="text-sm">Parol <span className="text-destructive">*</span></Label>
                        <div className="relative mt-1">
                          <Input
                            type={showPassword ? "text" : "password"}
                            placeholder="Kamida 6 ta belgi"
                            value={loginPassword}
                            onChange={(e) => setLoginPassword(e.target.value)}
                          />
                          <Button type="button" variant="ghost" size="icon"
                            className="absolute right-0 top-0 h-full px-3"
                            onClick={() => setShowPassword(!showPassword)}>
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </Button>
                        </div>
                      </div>
                      <div>
                        <Label className="text-sm">Parolni tasdiqlash <span className="text-destructive">*</span></Label>
                        <Input
                          className="mt-1"
                          type="password"
                          placeholder="Parolni qayta kiriting"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Rol: O'qituvchi (avtomatik belgilanadi)
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => {
                  setIsDialogOpen(false);
                  setEditingTeacher(null);
                  form.reset();
                  resetLoginState();
                }}>
                  Bekor qilish
                </Button>
                <Button type="submit" disabled={createTeacher.isPending || updateTeacher.isPending}>
                  {editingTeacher ? "Saqlash" : "Qo'shish"}
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deletingTeacher} onOpenChange={() => setDeletingTeacher(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>O'chirishni tasdiqlang</AlertDialogTitle>
            <AlertDialogDescription>
              "{deletingTeacher?.fullName}" o'qituvchisini o'chirishni xohlaysizmi?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Bekor qilish</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground">
              O'chirish
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
