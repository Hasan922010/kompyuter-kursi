import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetTeachers } from "@workspace/api-client-react";
import { Plus, Pencil, Trash2, UserCog, Key, Search } from "lucide-react";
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
import { useAuth } from "@/contexts/AuthContext";

const userSchema = z.object({
  username: z.string().min(3, "Login kamida 3 ta belgi"),
  password: z.string().min(6, "Parol kamida 6 ta belgi").or(z.literal("")),
  fullName: z.string().min(1, "F.I.Sh majburiy"),
  role: z.enum(["admin", "operator", "teacher"]),
  phone: z.string().optional(),
  status: z.enum(["active", "inactive"]),
  teacherId: z.coerce.number().optional(),
});
type UserForm = z.infer<typeof userSchema>;

const ROLES = [
  { value: "admin", label: "Admin", color: "bg-red-500" },
  { value: "operator", label: "Operator", color: "bg-blue-500" },
  { value: "teacher", label: "O'qituvchi", color: "bg-green-500" },
];

const fetchUsers = async (search?: string) => {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  const res = await fetch(`/api/users?${params}`, { credentials: "include" });
  return res.json();
};

export default function Foydalanuvchilar() {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();

  const { data, isLoading } = useQuery({ queryKey: ["users", search], queryFn: () => fetchUsers(search) });
  const { data: teachersData } = useGetTeachers({ limit: 100 });

  const form = useForm<UserForm>({
    resolver: zodResolver(userSchema),
    defaultValues: { username: "", password: "", fullName: "", role: "operator", phone: "", status: "active", teacherId: undefined },
  });

  const watchedRole = form.watch("role");

  const createMutation = useMutation({
    mutationFn: async (data: UserForm) => {
      const res = await fetch("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(data) });
      if (!res.ok) throw new Error((await res.json()).error);
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["users"] }); setOpen(false); form.reset(); toast({ title: "Foydalanuvchi qo'shildi" }); },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: UserForm }) => {
      const res = await fetch(`/api/users/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(data) });
      if (!res.ok) throw new Error((await res.json()).error);
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["users"] }); setOpen(false); setEditing(null); form.reset(); toast({ title: "Saqlandi" }); },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/users/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error((await res.json()).error);
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["users"] }); toast({ title: "O'chirildi" }); },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const handleEdit = (u: any) => {
    setEditing(u);
    form.reset({ username: u.username, password: "", fullName: u.fullName, role: u.role, phone: u.phone || "", status: u.status, teacherId: u.teacherId || undefined });
    setOpen(true);
  };

  const onSubmit = (d: UserForm) => {
    if (editing) updateMutation.mutate({ id: editing.id, data: d });
    else createMutation.mutate(d);
  };

  if (!isAdmin) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        <p>Bu sahifaga faqat adminlar kirishi mumkin</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><UserCog className="h-6 w-6" />Foydalanuvchilar</h1>
          <p className="text-muted-foreground text-sm mt-1">Tizim foydalanuvchilari va huquqlarini boshqaring</p>
        </div>
        <Button onClick={() => { setEditing(null); form.reset({ username: "", password: "", fullName: "", role: "operator", phone: "", status: "active" }); setOpen(true); }} className="gap-2">
          <Plus className="h-4 w-4" />Foydalanuvchi qo'shish
        </Button>
      </div>

      <div className="flex items-center gap-2 max-w-sm">
        <Search className="h-4 w-4 text-muted-foreground" />
        <Input placeholder="F.I.Sh bo'yicha qidirish..." value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      <div className="border rounded-md overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>F.I.Sh</TableHead>
              <TableHead>Login</TableHead>
              <TableHead>Rol</TableHead>
              <TableHead>Telefon</TableHead>
              <TableHead>O'qituvchi</TableHead>
              <TableHead>Holati</TableHead>
              <TableHead className="text-right">Amallar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>{Array.from({ length: 7 }).map((_, j) => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}</TableRow>
              ))
            ) : data?.data?.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-10">Foydalanuvchi topilmadi</TableCell></TableRow>
            ) : (
              data?.data?.map((u: any) => {
                const roleInfo = ROLES.find(r => r.value === u.role);
                return (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">{u.fullName}</TableCell>
                    <TableCell className="font-mono text-sm">{u.username}</TableCell>
                    <TableCell>
                      <Badge className={`${roleInfo?.color || "bg-gray-500"} text-white text-xs`}>{roleInfo?.label || u.role}</Badge>
                    </TableCell>
                    <TableCell>{u.phone || "—"}</TableCell>
                    <TableCell>{u.teacherName || "—"}</TableCell>
                    <TableCell>
                      <Badge variant={u.status === "active" ? "default" : "secondary"}>{u.status === "active" ? "Faol" : "Nofaol"}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => handleEdit(u)}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" className="text-destructive" onClick={() => confirm(`"${u.fullName}" o'chirilsinmi?`) && deleteMutation.mutate(u.id)}>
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
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editing ? "Foydalanuvchini tahrirlash" : "Yangi foydalanuvchi"}</DialogTitle><DialogDescription className="sr-only">Foydalanuvchi ma'lumotlarini kiriting</DialogDescription></DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
              <FormField control={form.control} name="fullName" render={({ field }) => (
                <FormItem><FormLabel>F.I.Sh</FormLabel><FormControl><Input placeholder="To'liq ismi" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <div className="grid grid-cols-2 gap-3">
                <FormField control={form.control} name="username" render={({ field }) => (
                  <FormItem><FormLabel>Login</FormLabel><FormControl><Input placeholder="username" {...field} disabled={!!editing} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="password" render={({ field }) => (
                  <FormItem><FormLabel>{editing ? "Yangi parol (ixtiyoriy)" : "Parol"}</FormLabel><FormControl><Input type="password" placeholder={editing ? "O'zgartirmaslik uchun bo'sh qoldiring" : "••••••"} {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="role" render={({ field }) => (
                  <FormItem><FormLabel>Rol</FormLabel><Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>{ROLES.map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="status" render={({ field }) => (
                  <FormItem><FormLabel>Holati</FormLabel><Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent><SelectItem value="active">Faol</SelectItem><SelectItem value="inactive">Nofaol</SelectItem></SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
              </div>
              <FormField control={form.control} name="phone" render={({ field }) => (
                <FormItem><FormLabel>Telefon (ixtiyoriy)</FormLabel><FormControl><Input placeholder="+998901234567" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              {watchedRole === "teacher" && (
                <FormField control={form.control} name="teacherId" render={({ field }) => (
                  <FormItem><FormLabel>Bog'liq o'qituvchi</FormLabel><Select onValueChange={v => field.onChange(Number(v))} value={field.value?.toString()}>
                    <FormControl><SelectTrigger><SelectValue placeholder="Tanlang" /></SelectTrigger></FormControl>
                    <SelectContent>{teachersData?.data?.map((t: any) => <SelectItem key={t.id} value={t.id.toString()}>{t.fullName}</SelectItem>)}</SelectContent>
                  </Select><FormMessage /></FormItem>
                )} />
              )}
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
