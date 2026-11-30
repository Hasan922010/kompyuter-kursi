import { useState, useMemo } from "react";
import { 
  useGetExpenses, 
  useCreateExpense, 
  useUpdateExpense, 
  useDeleteExpense, 
  getGetExpensesQueryKey 
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Receipt, Filter, X, TrendingDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { format } from "date-fns";
import { formatMoney } from "@/lib/utils";
import { MoneyInput } from "@/components/MoneyInput";
import { Label } from "@/components/ui/label";

const expenseSchema = z.object({
  name: z.string().min(1, "Nomi majburiy"),
  amount: z.coerce.number().min(1, "Summani kiriting"),
  date: z.string().min(1, "Sana majburiy"),
  note: z.string().optional(),
});

type ExpenseFormValues = z.infer<typeof expenseSchema>;

export default function Xarajatlar() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const { data: expensesData, isLoading } = useGetExpenses({
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    limit: 200,
  });

  const createExpense = useCreateExpense();
  const updateExpense = useUpdateExpense();
  const deleteExpense = useDeleteExpense();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const form = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      name: "",
      amount: 0,
      date: new Date().toISOString().split('T')[0],
      note: "",
    },
  });

  const filtered = useMemo(() => {
    if (!expensesData?.data) return [];
    if (!search.trim()) return expensesData.data;
    const q = search.toLowerCase();
    return expensesData.data.filter(e =>
      e.name.toLowerCase().includes(q) || (e.note ?? "").toLowerCase().includes(q)
    );
  }, [expensesData, search]);

  const totalAmount = useMemo(() => filtered.reduce((s, e) => s + Number(e.amount), 0), [filtered]);

  const hasFilters = search || startDate || endDate;

  const clearFilters = () => {
    setSearch("");
    setStartDate("");
    setEndDate("");
  };

  const onSubmit = (data: ExpenseFormValues) => {
    if (editingExpense) {
      updateExpense.mutate(
        { id: editingExpense.id, data },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetExpensesQueryKey() });
            setIsDialogOpen(false);
            setEditingExpense(null);
            form.reset();
            toast({ title: "Muvaffaqiyatli saqlandi" });
          },
          onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
        }
      );
    } else {
      createExpense.mutate(
        { data },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetExpensesQueryKey() });
            setIsDialogOpen(false);
            form.reset();
            toast({ title: "Muvaffaqiyatli qo'shildi" });
          },
          onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
        }
      );
    }
  };

  const handleEdit = (expense: any) => {
    setEditingExpense(expense);
    form.reset({
      name: expense.name,
      amount: expense.amount,
      date: expense.date instanceof Date
        ? expense.date.toISOString().split('T')[0]
        : String(expense.date).split('T')[0],
      note: expense.note || "",
    });
    setIsDialogOpen(true);
  };

  const handleDelete = (id: number) => {
    if (confirm("Haqiqatan ham ushbu xarajatni o'chirmoqchimisiz?")) {
      deleteExpense.mutate(
        { id },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetExpensesQueryKey() });
            toast({ title: "Muvaffaqiyatli o'chirildi" });
          },
          onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
        }
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between gap-4 items-start sm:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Xarajatlar</h1>
          <p className="text-muted-foreground">O'quv markazining barcha xarajatlarini nazorat qilish.</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) { setEditingExpense(null); form.reset(); } }}>
          <DialogTrigger asChild>
            <Button><Plus className="mr-2 h-4 w-4" /> Yangi xarajat</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editingExpense ? "Xarajatni tahrirlash" : "Yangi xarajat qo'shish"}</DialogTitle>
              <DialogDescription className="sr-only">Xarajat ma'lumotlarini kiriting</DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem><FormLabel>Xarajat nomi</FormLabel><FormControl><Input placeholder="Masalan: Ijara to'lovi" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="amount" render={({ field }) => (
                  <FormItem><FormLabel>Summa (UZS)</FormLabel><FormControl><MoneyInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="date" render={({ field }) => (
                  <FormItem><FormLabel>Sana</FormLabel><FormControl><Input type="date" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="note" render={({ field }) => (
                  <FormItem><FormLabel>Izoh</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <div className="flex justify-end pt-4">
                  <Button type="submit" disabled={createExpense.isPending || updateExpense.isPending}>Saqlash</Button>
                </div>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-4 pb-4">
          <div className="flex flex-wrap gap-3 items-end">
            <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground min-w-fit">
              <Filter className="h-4 w-4" /> Filtrlar
            </div>
            <div className="flex-1 min-w-[160px] max-w-[240px]">
              <Label className="text-xs mb-1 block">Xarajat nomi qidirish</Label>
              <Input
                placeholder="Nom yoki izoh..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9"
              />
            </div>
            <div className="min-w-[140px]">
              <Label className="text-xs mb-1 block">Boshlanish sanasi</Label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-9" />
            </div>
            <div className="min-w-[140px]">
              <Label className="text-xs mb-1 block">Tugash sanasi</Label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-9" />
            </div>
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters} className="gap-1 h-9">
                <X className="h-3.5 w-3.5" /> Tozalash
              </Button>
            )}
            <div className="ml-auto flex items-center gap-2 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 rounded-md px-3 py-1.5">
              <TrendingDown className="h-4 w-4 text-orange-600" />
              <span className="text-sm font-medium text-orange-700 dark:text-orange-400">
                Jami: {formatMoney(totalAmount)}
              </span>
              {filtered.length !== (expensesData?.total ?? 0) && (
                <span className="text-xs text-muted-foreground">({filtered.length} ta)</span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="border rounded-md">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nomi</TableHead>
              <TableHead>Summa</TableHead>
              <TableHead>Sana</TableHead>
              <TableHead>Izoh</TableHead>
              <TableHead className="text-right">Amallar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-[150px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[200px]" /></TableCell>
                  <TableCell><Skeleton className="h-8 w-16 ml-auto" /></TableCell>
                </TableRow>
              ))
            ) : filtered.length > 0 ? (
              filtered.map((expense) => (
                <TableRow key={expense.id}>
                  <TableCell className="font-medium">{expense.name}</TableCell>
                  <TableCell className="font-medium text-orange-600">{formatMoney(Number(expense.amount))}</TableCell>
                  <TableCell>
                    {format(new Date((expense.date as unknown as string) + 'T12:00:00'), "dd.MM.yyyy")}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{expense.note}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" onClick={() => handleEdit(expense)}><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="text-destructive" onClick={() => handleDelete(expense.id)}><Trash2 className="h-4 w-4" /></Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={5} className="h-32 text-center">
                  <div className="flex flex-col items-center justify-center text-muted-foreground">
                    <Receipt className="h-8 w-8 mb-2 opacity-50" />
                    <p>{hasFilters ? "Filtr bo'yicha xarajat topilmadi" : "Xarajatlar topilmadi"}</p>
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
