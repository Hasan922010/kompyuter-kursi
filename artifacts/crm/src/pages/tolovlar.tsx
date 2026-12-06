import { useState, useMemo, useEffect } from "react";
import { 
  useGetPayments, 
  useCreatePayment, 
  useDeletePayment, 
  useGetStudents,
  useGetSettings,
  useGetStudentPaymentInfo,
  getGetStudentPaymentInfoQueryKey,
  getGetPaymentsQueryKey,
  getGetStudentsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Search, CreditCard, FileText, Filter, X, TrendingUp, ChevronsUpDown, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { format } from "date-fns";
import { escapeHtml, formatMoney } from "@/lib/utils";
import { MoneyInput } from "@/components/MoneyInput";
import { cn } from "@/lib/utils";

const paymentSchema = z.object({
  studentId: z.coerce.number().min(1, "O'quvchini tanlang"),
  amount: z.coerce.number().min(1, "Summani kiriting"),
  paymentType: z.enum(["cash", "card", "click", "payme"]),
  date: z.string().min(1, "Sanani kiriting"),
  note: z.string().optional(),
  periodStart: z.string().optional(),
  periodEnd: z.string().optional(),
});

type PaymentFormValues = z.infer<typeof paymentSchema>;

const PAYMENT_TYPE_LABELS: Record<string, string> = {
  cash: "Naqd",
  card: "Plastik",
  click: "Click",
  payme: "Payme",
};

const PAYMENT_TYPE_COLORS: Record<string, string> = {
  cash: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
  card: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
  click: "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400",
  payme: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400",
};

export default function Tolovlar() {
  const [search, setSearch] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [paymentTypeFilter, setPaymentTypeFilter] = useState("all");
  const [studentComboOpen, setStudentComboOpen] = useState(false);

  const { data: settingsData } = useGetSettings();
  const orgName = settingsData?.organizationName || settingsData?.appName || "O'quv Markazi";

  const { data: paymentsData, isLoading } = useGetPayments({
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    limit: 200,
  });
  const { data: allStudentsData } = useGetStudents({ limit: 1000, status: "active" });

  const { data: paymentInfo, isLoading: paymentInfoLoading } = useGetStudentPaymentInfo(
    selectedStudentId ?? 0,
    { query: { enabled: !!selectedStudentId, queryKey: getGetStudentPaymentInfoQueryKey(selectedStudentId ?? 0) } }
  );

  const createPayment = useCreatePayment();
  const deletePayment = useDeletePayment();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const form = useForm<PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      studentId: 0,
      amount: 0,
      paymentType: "cash",
      date: new Date().toISOString().split('T')[0],
      note: "",
      periodStart: "",
      periodEnd: "",
    },
  });

  // O'quvchi tanlanganda: oylik narx va davr sanalarini avtomatik to'ldirish
  useEffect(() => {
    if (paymentInfo) {
      form.setValue("amount", paymentInfo.monthlyFee);
      form.setValue("periodStart", paymentInfo.currentPeriodStart);
      form.setValue("periodEnd", paymentInfo.currentPeriodEnd);
    }
  }, [paymentInfo, form]);

  const selectedStudent = allStudentsData?.data.find(s => s.id === selectedStudentId);

  const filtered = useMemo(() => {
    if (!paymentsData?.data) return [];
    let list = paymentsData.data;
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(p =>
        p.studentName.toLowerCase().includes(q) ||
        p.courseName.toLowerCase().includes(q) ||
        (p.receiptNumber ?? "").toLowerCase().includes(q)
      );
    }
    if (paymentTypeFilter !== "all") {
      list = list.filter(p => p.paymentType === paymentTypeFilter);
    }
    return list;
  }, [paymentsData, search, paymentTypeFilter]);

  const totalAmount = useMemo(() => filtered.reduce((s, p) => s + Number(p.amount), 0), [filtered]);

  const hasFilters = search || startDate || endDate || paymentTypeFilter !== "all";

  const clearFilters = () => {
    setSearch("");
    setStartDate("");
    setEndDate("");
    setPaymentTypeFilter("all");
  };

  const onSubmit = (data: PaymentFormValues) => {
    createPayment.mutate(
      { data },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetPaymentsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetStudentsQueryKey() });
          setIsDialogOpen(false);
          form.reset();
          setSelectedStudentId(null);
          toast({ title: "To'lov muvaffaqiyatli saqlandi" });
        },
        onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
      }
    );
  };

  const handleDelete = (id: number) => {
    if (confirm("Haqiqatan ham ushbu to'lovni o'chirmoqchimisiz?")) {
      deletePayment.mutate(
        { id },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetPaymentsQueryKey() });
            queryClient.invalidateQueries({ queryKey: getGetStudentsQueryKey() });
            toast({ title: "Muvaffaqiyatli o'chirildi" });
          },
          onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
        }
      );
    }
  };

  const printReceipt = (payment: any) => {
    const receiptHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>To'lov cheki</title>
  <style>
    @page {
      size: 58mm 110mm;
      margin: 2mm;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: monospace;
      font-size: 9pt;
      width: 54mm;
      color: #000;
    }
    .center { text-align: center; }
    .right { text-align: right; }
    .bold { font-weight: bold; }
    .org-name { font-size: 10pt; font-weight: bold; text-align: center; margin-bottom: 2px; }
    .title { font-size: 8pt; text-align: center; margin-bottom: 4px; }
    .divider { border-top: 1px dashed #000; margin: 3px 0; }
    .row { display: flex; justify-content: space-between; margin: 2px 0; font-size: 8pt; }
    .label { color: #333; }
    .total-row { font-size: 10pt; font-weight: bold; text-align: right; margin: 4px 0 2px; }
    .footer { font-size: 7.5pt; text-align: center; margin-top: 5px; }
  </style>
</head>
<body>
  <div class="org-name">${escapeHtml(orgName)}</div>
  ${(settings as any)?.taxId ? `<div class="center" style="font-size:7.5pt;">STIR: ${escapeHtml((settings as any).taxId)}</div>` : ""}
  ${(settings as any)?.address ? `<div class="center" style="font-size:7pt;">${escapeHtml((settings as any).address)}</div>` : ""}
  <div class="title">ICHKI TO'LOV KVITANSIYASI</div>
  <div class="divider"></div>
  <div class="row"><span class="label">Kvitansiya:</span><span class="bold">${escapeHtml(payment.receiptNumber || ("#" + payment.id))}</span></div>
  ${payment.fiscalReceiptNumber ? `<div class="row"><span class="label">Fiskal chek:</span><span>${escapeHtml(payment.fiscalReceiptNumber)}</span></div>` : ""}
  <div class="row"><span class="label">Sana:</span><span>${escapeHtml(format(new Date(payment.date + 'T12:00:00'), "dd.MM.yyyy"))}</span></div>
  <div class="divider"></div>
  <div class="row"><span class="label">O'quvchi:</span><span></span></div>
  <div style="font-size:8pt;font-weight:bold;margin:1px 0 2px;">${escapeHtml(payment.studentName)}</div>
  <div class="row"><span class="label">Kurs:</span><span>${escapeHtml(payment.courseName)}</span></div>
  <div class="row"><span class="label">To'lov turi:</span><span>${escapeHtml(PAYMENT_TYPE_LABELS[payment.paymentType] ?? payment.paymentType)}</span></div>
  <div class="divider"></div>
  <div class="total-row">JAMI: ${escapeHtml(formatMoney(payment.amount))}</div>
  <div class="divider"></div>
  <div class="footer">Xizmatlaringiz uchun rahmat!</div>
</body>
</html>`;
    const printWindow = window.open('', '', 'width=220,height=420');
    if (printWindow) {
      printWindow.document.write(receiptHtml);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => { printWindow.print(); printWindow.close(); }, 300);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between gap-4 items-start sm:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">To'lovlar</h1>
          <p className="text-muted-foreground">O'quvchilar to'lovlarini qabul qilish va nazorat qilish.</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) { form.reset({ studentId: 0, amount: 0, paymentType: "cash", date: new Date().toISOString().split('T')[0], note: "", periodStart: "", periodEnd: "" }); setSelectedStudentId(null); setStudentComboOpen(false); } }}>
          <DialogTrigger asChild>
            <Button><Plus className="mr-2 h-4 w-4" /> Yangi to'lov</Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Yangi to'lov qabul qilish</DialogTitle>
              <DialogDescription className="sr-only">To'lov ma'lumotlarini kiriting</DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField control={form.control} name="studentId" render={({ field }) => (
                  <FormItem>
                    <FormLabel>O'quvchini tanlang</FormLabel>
                    <Popover open={studentComboOpen} onOpenChange={setStudentComboOpen}>
                      <PopoverTrigger asChild>
                        <FormControl>
                          <Button
                            variant="outline"
                            role="combobox"
                            className={cn("w-full justify-between font-normal", !field.value && "text-muted-foreground")}
                          >
                            {field.value
                              ? (() => { const s = allStudentsData?.data.find(s => s.id === Number(field.value)); return s ? `${s.fullName} (${s.phone})` : "O'quvchini tanlang"; })()
                              : "O'quvchini tanlang"}
                            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                          </Button>
                        </FormControl>
                      </PopoverTrigger>
                      <PopoverContent className="w-[420px] p-0" align="start">
                        <Command>
                          <CommandInput placeholder="Ism yoki telefon raqami..." />
                          <CommandList>
                            <CommandEmpty>O'quvchi topilmadi</CommandEmpty>
                            <CommandGroup>
                              {(allStudentsData?.data ?? []).map((s) => (
                                <CommandItem
                                  key={s.id}
                                  value={`${s.fullName} ${s.phone}`}
                                  onSelect={() => {
                                    field.onChange(s.id);
                                    setSelectedStudentId(s.id);
                                    setStudentComboOpen(false);
                                  }}
                                >
                                  <Check className={cn("mr-2 h-4 w-4", Number(field.value) === s.id ? "opacity-100" : "opacity-0")} />
                                  <span className="flex-1">{s.fullName}</span>
                                  <span className="text-muted-foreground text-xs ml-2">{s.phone}</span>
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                    <FormMessage />
                  </FormItem>
                )} />

                {selectedStudentId && (
                  <div className="rounded-lg border bg-muted/40 p-3 text-sm space-y-2">
                    {paymentInfoLoading ? (
                      <div className="text-muted-foreground text-xs">To'lov ma'lumotlari yuklanmoqda...</div>
                    ) : paymentInfo ? (
                      <>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                          <div><span className="text-muted-foreground">Kurs:</span> {selectedStudent?.courseName}</div>
                          <div><span className="text-muted-foreground">Smena:</span> {selectedStudent?.shift}</div>
                          <div>
                            <span className="text-muted-foreground">Oylik to'lov:</span>
                            <span className="font-semibold ml-1">{formatMoney(paymentInfo.monthlyFee)}</span>
                            {paymentInfo.customMonthlyFee != null && (
                              <span className="text-xs text-blue-600 ml-1">(individual)</span>
                            )}
                          </div>
                          <div>
                            <span className="text-muted-foreground">Davr raqami:</span>
                            <span className="font-medium ml-1">{paymentInfo.periodNumber}-davr</span>
                          </div>
                        </div>
                        <div className="border-t pt-2 grid grid-cols-1 gap-1">
                          <div className="flex items-center gap-1">
                            <span className="text-muted-foreground">Joriy davr:</span>
                            <span className="font-medium">
                              {paymentInfo.currentPeriodStart.split("-").reverse().join(".")} – {paymentInfo.currentPeriodEnd.split("-").reverse().join(".")}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="text-muted-foreground">Keyingi to'lov:</span>
                              <span className="font-medium ml-1">{paymentInfo.nextPaymentDate.split("-").reverse().join(".")}</span>
                            </div>
                            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                              paymentInfo.paymentStatus === "paid" ? "bg-green-100 text-green-700" :
                              paymentInfo.paymentStatus === "partial" ? "bg-yellow-100 text-yellow-700" :
                              paymentInfo.paymentStatus === "overdue" ? "bg-red-100 text-red-700" :
                              "bg-orange-100 text-orange-700"
                            }`}>
                              {paymentInfo.paymentStatus === "paid" ? "To'langan" :
                               paymentInfo.paymentStatus === "partial" ? "Qisman to'langan" :
                               paymentInfo.paymentStatus === "overdue" ? "Muddati o'tgan" : "Qarzdor"}
                            </span>
                          </div>
                        </div>
                        <div className="border-t pt-2 grid grid-cols-3 gap-2 text-center">
                          <div>
                            <div className="text-xs text-muted-foreground">Jami to'langan</div>
                            <div className="font-semibold text-green-600">{formatMoney(paymentInfo.totalPaid)}</div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground">Bu oy uchun</div>
                            <div className="font-semibold">{formatMoney(paymentInfo.totalOwed)}</div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground">Qarz</div>
                            <div className={`font-semibold ${paymentInfo.debt > 0 ? "text-destructive" : "text-green-600"}`}>
                              {formatMoney(paymentInfo.debt)}
                            </div>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <div><span className="text-muted-foreground">Kurs:</span> {selectedStudent?.courseName}</div>
                        <div><span className="text-muted-foreground">Smena:</span> {selectedStudent?.shift}</div>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4">
                  <FormField control={form.control} name="amount" render={({ field }) => (
                    <FormItem><FormLabel>Summa (UZS)</FormLabel><FormControl><MoneyInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="paymentType" render={({ field }) => (
                    <FormItem><FormLabel>To'lov turi</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl><SelectTrigger><SelectValue placeholder="Tanlang" /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="cash">Naqd</SelectItem>
                          <SelectItem value="card">Plastik</SelectItem>
                          <SelectItem value="click">Click</SelectItem>
                          <SelectItem value="payme">Payme</SelectItem>
                        </SelectContent>
                      </Select><FormMessage /></FormItem>
                  )} />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <FormField control={form.control} name="date" render={({ field }) => (
                    <FormItem><FormLabel>Sana</FormLabel><FormControl><Input type="date" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="note" render={({ field }) => (
                    <FormItem><FormLabel>Izoh</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>

                <div className="flex justify-end pt-4">
                  <Button type="submit" disabled={createPayment.isPending}>Saqlash</Button>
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
            <div className="flex-1 min-w-[160px] max-w-[220px]">
              <Label className="text-xs mb-1 block">O'quvchi / kvitansiya qidirish</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Qidirish..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-9 pl-8"
                />
              </div>
            </div>
            <div className="min-w-[130px]">
              <Label className="text-xs mb-1 block">To'lov turi</Label>
              <Select value={paymentTypeFilter} onValueChange={setPaymentTypeFilter}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Barchasi</SelectItem>
                  <SelectItem value="cash">Naqd</SelectItem>
                  <SelectItem value="card">Plastik</SelectItem>
                  <SelectItem value="click">Click</SelectItem>
                  <SelectItem value="payme">Payme</SelectItem>
                </SelectContent>
              </Select>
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
            <div className="ml-auto flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-md px-3 py-1.5">
              <TrendingUp className="h-4 w-4 text-emerald-600" />
              <span className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
                Jami: {formatMoney(totalAmount)}
              </span>
              {filtered.length !== (paymentsData?.total ?? 0) && (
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
              <TableHead>Kvitansiya</TableHead>
              <TableHead>O'quvchi / Kurs</TableHead>
              <TableHead>Sana</TableHead>
              <TableHead>To'lov turi</TableHead>
              <TableHead className="text-right">Summa</TableHead>
              <TableHead className="text-right">Amallar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-[80px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[200px]" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                  <TableCell><Skeleton className="h-6 w-[80px] rounded-full" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-[100px] ml-auto" /></TableCell>
                  <TableCell><Skeleton className="h-8 w-20 ml-auto" /></TableCell>
                </TableRow>
              ))
            ) : filtered.length > 0 ? (
              filtered.map((payment) => (
                <TableRow key={payment.id}>
                  <TableCell className="font-mono text-xs">{payment.receiptNumber || `#${payment.id}`}</TableCell>
                  <TableCell>
                    <div className="font-medium">{payment.studentName}</div>
                    <div className="text-xs text-muted-foreground">{payment.courseName} {payment.shift ? `(${payment.shift})` : ''}</div>
                  </TableCell>
                  <TableCell>{format(new Date(payment.date + 'T12:00:00'), "dd.MM.yyyy")}</TableCell>
                  <TableCell>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${PAYMENT_TYPE_COLORS[payment.paymentType] ?? ""}`}>
                      {PAYMENT_TYPE_LABELS[payment.paymentType] ?? payment.paymentType}
                    </span>
                  </TableCell>
                  <TableCell className="text-right font-medium text-emerald-600">
                    {formatMoney(Number(payment.amount))}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" onClick={() => printReceipt(payment)} title="Chek chiqarish">
                      <FileText className="h-4 w-4 text-blue-500" />
                    </Button>
                    <Button variant="ghost" size="icon" className="text-destructive" onClick={() => handleDelete(payment.id)} title="O'chirish">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={6} className="h-32 text-center">
                  <div className="flex flex-col items-center justify-center text-muted-foreground">
                    <CreditCard className="h-8 w-8 mb-2 opacity-50" />
                    <p>{hasFilters ? "Filtr bo'yicha to'lov topilmadi" : "To'lovlar topilmadi"}</p>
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
