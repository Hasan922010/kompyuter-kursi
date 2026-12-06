import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useGetFinancialReport,
  useGetCourses,
  useGetTeachers,
  useGetDebtors,
} from "@workspace/api-client-react";
import {
  FileBarChart, Filter, Download, ArrowDownToLine, Users,
  Calendar, TrendingUp, Clock, CreditCard, AlertCircle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { escapeHtml, formatMoney } from "@/lib/utils";

function thisMonthStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function payStatusBadge(status: string) {
  const classes: Record<string, string> = {
    "To'langan": "bg-green-100 text-green-800",
    "Ortiqcha to'langan": "bg-blue-100 text-blue-800",
    "Qisman to'langan": "bg-yellow-100 text-yellow-800",
    "Qarzdor": "bg-red-100 text-red-800",
    "To'lanmagan": "bg-gray-100 text-gray-700",
  };
  return classes[status] || "bg-gray-100 text-gray-700";
}

export default function Hisobotlar() {
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [courseId, setCourseId] = useState<string>("all");
  const [teacherId, setTeacherId] = useState<string>("all");
  const [billingMonth, setBillingMonth] = useState<string>(thisMonthStr());

  const { data: courses } = useGetCourses();
  const { data: teachers } = useGetTeachers();

  const { data: report, isLoading: isReportLoading } = useGetFinancialReport({
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    courseId: courseId !== "all" ? Number(courseId) : undefined,
    teacherId: teacherId !== "all" ? Number(teacherId) : undefined,
  });

  const { data: debtors, isLoading: isDebtorsLoading } = useGetDebtors();

  const { data: monthlyBilling, isLoading: billingLoading } = useQuery({
    queryKey: ["students-billing", billingMonth],
    queryFn: async () => {
      const r = await fetch(`/api/reports/students-billing?month=${billingMonth}`, { credentials: "include" });
      return r.json();
    },
    enabled: !!billingMonth,
  });

  const billingRows: any[] = monthlyBilling?.data || [];
  const billingSummary = monthlyBilling?.summary || {};

  const handleExportPdf = () => {
    const printWindow = window.open("", "", "width=900,height=700");
    if (printWindow) {
      printWindow.document.write(`<html><head><title>Moliyaviy Hisobot</title>
        <style>body{font-family:sans-serif}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;font-size:13px}th{background:#f5f5f5}</style>
      </head><body>
        <h2>Moliyaviy Hisobot</h2>
        ${startDate || endDate ? `<p>Davr: ${escapeHtml(startDate || "...")} dan ${escapeHtml(endDate || "...")} gacha</p>` : ""}
        <h3>Umumiy ko'rsatkichlar</h3>
        <ul>
          <li>Jami tushumlar: ${escapeHtml(formatMoney(report?.totalPayments || 0))}</li>
          <li>Jami xarajatlar: ${escapeHtml(formatMoney(report?.totalExpenses || 0))}</li>
          <li>Sof foyda: ${escapeHtml(formatMoney(report?.netProfit || 0))}</li>
        </ul>
      </body></html>`);
      printWindow.document.close();
      setTimeout(() => { printWindow.print(); printWindow.close(); }, 250);
    }
  };

  const handleExportBillingExcel = () => {
    const a = document.createElement("a");
    a.href = `/api/reports/export/monthly-billing?month=${billingMonth}`;
    a.download = `oylik-hisob-${billingMonth}.xlsx`;
    a.click();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between gap-4 items-start sm:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Hisobotlar</h1>
          <p className="text-muted-foreground">Moliyaviy hisobotlar, qarzdorlar va oylik hisob-kitob.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => {
            const url = `/api/reports/export/financial${startDate ? `?startDate=${startDate}` : ""}${endDate ? `${startDate ? "&" : "?"}endDate=${endDate}` : ""}`;
            const a = document.createElement("a"); a.href = url; a.download = "moliyaviy-hisobot.xlsx"; a.click();
          }}>
            <ArrowDownToLine className="mr-2 h-4 w-4" /> Moliyaviy Excel
          </Button>
          <Button variant="outline" size="sm" onClick={() => {
            const a = document.createElement("a"); a.href = "/api/reports/export/debtors"; a.download = "qarzdorlar.xlsx"; a.click();
          }}>
            <Users className="mr-2 h-4 w-4" /> Qarzdorlar Excel
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportPdf}>
            <Download className="mr-2 h-4 w-4" /> PDF
          </Button>
        </div>
      </div>

      <Tabs defaultValue="financial" className="w-full">
        <TabsList className="flex-wrap h-auto gap-1">
          <TabsTrigger value="financial" className="gap-1"><FileBarChart className="h-4 w-4" />Moliyaviy hisobot</TabsTrigger>
          <TabsTrigger value="billing" className="gap-1"><Calendar className="h-4 w-4" />Oylik hisob-kitob</TabsTrigger>
          <TabsTrigger value="debtors" className="gap-1"><AlertCircle className="h-4 w-4" />Qarzdorlar</TabsTrigger>
        </TabsList>

        {/* ===== MOLIYAVIY HISOBOT ===== */}
        <TabsContent value="financial" className="space-y-6 pt-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2 text-lg font-semibold"><Filter className="h-5 w-5" />Filtrlar</div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="space-y-2">
                  <Label>Boshlanish sanasi</Label>
                  <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Tugash sanasi</Label>
                  <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Kurs</Label>
                  <Select value={courseId} onValueChange={setCourseId}>
                    <SelectTrigger><SelectValue placeholder="Barchasi" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Barchasi</SelectItem>
                      {courses?.data.map((c) => <SelectItem key={c.id} value={c.id.toString()}>{c.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>O'qituvchi</Label>
                  <Select value={teacherId} onValueChange={setTeacherId}>
                    <SelectTrigger><SelectValue placeholder="Barchasi" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Barchasi</SelectItem>
                      {teachers?.data.map((t) => <SelectItem key={t.id} value={t.id.toString()}>{t.fullName}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardTitle className="text-sm font-medium">Jami tushumlar</CardTitle>
                <ArrowDownToLine className="h-4 w-4 text-emerald-500" />
              </CardHeader>
              <CardContent>
                {isReportLoading ? <Skeleton className="h-7 w-24" /> : (
                  <div className="text-2xl font-bold text-emerald-600">{formatMoney(report?.totalPayments || 0)}</div>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardTitle className="text-sm font-medium">Jami xarajatlar</CardTitle>
                <ArrowDownToLine className="h-4 w-4 text-orange-500 rotate-180" />
              </CardHeader>
              <CardContent>
                {isReportLoading ? <Skeleton className="h-7 w-24" /> : (
                  <div className="text-2xl font-bold text-orange-600">{formatMoney(report?.totalExpenses || 0)}</div>
                )}
              </CardContent>
            </Card>
            <Card className="bg-primary/5">
              <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                <CardTitle className="text-sm font-medium">Sof foyda</CardTitle>
                <FileBarChart className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                {isReportLoading ? <Skeleton className="h-7 w-24" /> : (
                  <div className="text-2xl font-bold text-primary">{formatMoney(report?.netProfit || 0)}</div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Kurslar bo'yicha tushumlar</CardTitle></CardHeader>
              <CardContent>
                {isReportLoading ? <div className="space-y-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-full" /></div>
                  : report?.paymentsByCourse && report.paymentsByCourse.length > 0 ? (
                    <div className="space-y-4">
                      {report.paymentsByCourse.map((c) => (
                        <div key={c.courseId} className="flex items-center justify-between">
                          <span className="font-medium">{c.courseName}</span>
                          <span className="text-emerald-600 font-medium">{formatMoney(c.total)}</span>
                        </div>
                      ))}
                    </div>
                  ) : <p className="text-sm text-muted-foreground text-center py-4">Ma'lumot yo'q</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>O'qituvchilar bo'yicha tushumlar</CardTitle></CardHeader>
              <CardContent>
                {isReportLoading ? <div className="space-y-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-full" /></div>
                  : report?.paymentsByTeacher && report.paymentsByTeacher.length > 0 ? (
                    <div className="space-y-4">
                      {report.paymentsByTeacher.map((t) => (
                        <div key={t.teacherId} className="flex items-center justify-between">
                          <span className="font-medium">{t.teacherName}</span>
                          <span className="text-emerald-600 font-medium">{formatMoney(t.total)}</span>
                        </div>
                      ))}
                    </div>
                  ) : <p className="text-sm text-muted-foreground text-center py-4">Ma'lumot yo'q</p>}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ===== OYLIK HISOB-KITOB ===== */}
        <TabsContent value="billing" className="space-y-4 pt-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <Label>Oy:</Label>
              <Input
                type="month"
                value={billingMonth}
                onChange={(e) => setBillingMonth(e.target.value)}
                className="w-44"
              />
            </div>
            <Button variant="outline" size="sm" onClick={handleExportBillingExcel}>
              <ArrowDownToLine className="mr-2 h-4 w-4" /> Excel yuklash
            </Button>
          </div>

          {/* Oylik umumiy ko'rsatkichlar */}
          {!billingLoading && billingRows.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="border rounded-lg p-3 bg-card text-center">
                <p className="text-lg font-bold">{billingSummary.totalStudents || 0}</p>
                <p className="text-xs text-muted-foreground">O'quvchilar</p>
              </div>
              <div className="border rounded-lg p-3 bg-card text-center">
                <p className="text-lg font-bold text-green-600">{formatMoney(billingSummary.totalPaid || 0)}</p>
                <p className="text-xs text-muted-foreground">Jami to'langan</p>
              </div>
              <div className="border rounded-lg p-3 bg-card text-center">
                <p className="text-lg font-bold text-red-500">{formatMoney(billingSummary.totalDebt || 0)}</p>
                <p className="text-xs text-muted-foreground">Jami qarz</p>
              </div>
              <div className="border rounded-lg p-3 bg-card text-center">
                <p className="text-lg font-bold text-blue-600">{formatMoney(billingSummary.totalCredit || 0)}</p>
                <p className="text-xs text-muted-foreground">Ortiqcha to'lov</p>
              </div>
              <div className="border rounded-lg p-3 bg-card text-center">
                <p className="text-lg font-bold">{billingSummary.totalPresentDays || 0}</p>
                <p className="text-xs text-muted-foreground">Jami kelgan kun</p>
              </div>
            </div>
          )}

          <div className="border rounded-md overflow-x-auto">
            {billingLoading ? (
              <div className="p-4 space-y-2">
                {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
              </div>
            ) : billingRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 gap-2 text-muted-foreground">
                <Calendar className="h-10 w-10 opacity-30" />
                <p>Hozircha aktiv o'quvchilar yo'q</p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="text-xs">
                    <TableHead className="whitespace-nowrap">O'quvchi</TableHead>
                    <TableHead className="whitespace-nowrap">Kurs / Smena</TableHead>
                    <TableHead className="text-right whitespace-nowrap">Oylik to'lov</TableHead>
                    <TableHead className="text-right whitespace-nowrap">Kunlik tarif</TableHead>
                    <TableHead className="text-right whitespace-nowrap text-green-600">Jami to'langan</TableHead>
                    <TableHead className="text-center whitespace-nowrap">Bu oy kelgan</TableHead>
                    <TableHead className="text-center whitespace-nowrap">Jami kelgan</TableHead>
                    <TableHead className="text-right whitespace-nowrap font-bold">Balans</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {billingRows.map((row: any) => (
                    <TableRow key={row.studentId} className={
                      row.netDebt > 0 ? "bg-red-50/30 dark:bg-red-950/10" :
                      row.netCredit > 0 ? "bg-blue-50/30 dark:bg-blue-950/10" : ""
                    }>
                      <TableCell className="font-medium whitespace-nowrap">
                        <a href={`/oquvchilar/${row.studentId}`} className="text-primary hover:underline">{row.fullName}</a>
                      </TableCell>
                      <TableCell className="text-sm">
                        <div>{row.courseName}</div>
                        <div className="text-xs text-muted-foreground">{row.shift}</div>
                      </TableCell>
                      <TableCell className="text-right text-sm">{formatMoney(row.monthlyFee)}</TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">{formatMoney(row.dailyRate)}</TableCell>
                      <TableCell className="text-right text-green-600 font-medium text-sm">{formatMoney(row.totalPaid)}</TableCell>
                      <TableCell className="text-center font-medium">{row.monthPresentDays}</TableCell>
                      <TableCell className="text-center font-medium">{row.totalPresentDays}</TableCell>
                      <TableCell className="text-right font-bold text-sm">
                        {row.netDebt > 0
                          ? <span className="text-red-500">−{formatMoney(row.netDebt)}</span>
                          : row.netCredit > 0
                          ? <span className="text-blue-600">+{formatMoney(row.netCredit)}</span>
                          : <span className="text-green-600">0</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          <div className="p-3 bg-muted/50 rounded-lg text-xs text-muted-foreground">
            <p className="font-medium text-foreground mb-1">Hisoblash formulasi:</p>
            <p><strong>Kunlik tarif</strong> = Oylik to'lov ÷ (haftada 5 kun → 20, haftada 3 kun → 12)</p>
            <p><strong>Balans</strong> = Boshlang'ich balans + Jami to'langan − (Jami kelgan kun × Kunlik tarif)</p>
            <p className="mt-1 text-red-500">Manfiy = qarz &nbsp;|&nbsp; <span className="text-blue-600">Musbat = ortiqcha to'lov</span></p>
          </div>
        </TabsContent>

        {/* ===== QARZDORLAR ===== */}
        <TabsContent value="debtors" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Qarzdorlar ro'yxati</CardTitle>
              <CardDescription>Hisob-kitob bo'yicha qarzdor o'quvchilar</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>F.I.Sh</TableHead>
                    <TableHead>Telefon</TableHead>
                    <TableHead>Kurs</TableHead>
                    <TableHead>Smena</TableHead>
                    <TableHead className="text-right">Qarz miqdori</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isDebtorsLoading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <TableRow key={i}>
                        <TableCell><Skeleton className="h-4 w-[150px]" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-[100px]" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-[120px]" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-[80px]" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-[100px] ml-auto" /></TableCell>
                      </TableRow>
                    ))
                  ) : debtors && debtors.length > 0 ? (
                    debtors.map((debtor, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-medium">{debtor.fullName}</TableCell>
                        <TableCell>{debtor.phone}</TableCell>
                        <TableCell>{debtor.courseName}</TableCell>
                        <TableCell>{debtor.shift || "—"}</TableCell>
                        <TableCell className="text-right text-destructive font-medium">{formatMoney(debtor.debt)}</TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={5} className="h-32 text-center">
                        <div className="flex flex-col items-center justify-center text-muted-foreground">
                          <Users className="h-8 w-8 mb-2 opacity-50" />
                          <p>Qarzdorlar yo'q</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
