import { useParams, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft, User, Phone, BookOpen, CalendarCheck, CreditCard,
  ClipboardList, TrendingUp, AlertCircle, History, ArrowRight,
  Calendar, Clock
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { formatMoney } from "@/lib/utils";

function formatDate(d: string) {
  if (!d) return "—";
  return new Date(d + "T12:00:00").toLocaleDateString("ru-RU");
}

export default function OquvchiProfil() {
  const params = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const id = Number(params.id);

  const { data: student, isLoading: sLoad } = useQuery({
    queryKey: ["student", id],
    queryFn: async () => { const r = await fetch(`/api/students/${id}`, { credentials: "include" }); return r.json(); },
    enabled: !!id,
  });
  const { data: payments, isLoading: pLoad } = useQuery({
    queryKey: ["student-payments", id],
    queryFn: async () => { const r = await fetch(`/api/payments?studentId=${id}&limit=100`, { credentials: "include" }); return r.json(); },
    enabled: !!id,
  });
  const { data: attendance, isLoading: aLoad } = useQuery({
    queryKey: ["student-attendance", id],
    queryFn: async () => { const r = await fetch(`/api/attendance/student/${id}?limit=200`, { credentials: "include" }); return r.json(); },
    enabled: !!id,
  });
  const { data: exams, isLoading: eLoad } = useQuery({
    queryKey: ["student-exams", id],
    queryFn: async () => { const r = await fetch(`/api/exams?studentId=${id}`, { credentials: "include" }); return r.json(); },
    enabled: !!id,
  });
  const { data: historyData, isLoading: hLoad } = useQuery({
    queryKey: ["student-history", id],
    queryFn: async () => { const r = await fetch(`/api/students/${id}/history`, { credentials: "include" }); return r.json(); },
    enabled: !!id,
  });
  const { data: monthlyHistory, isLoading: periodsLoad } = useQuery({
    queryKey: ["student-monthly-history", id],
    queryFn: async () => { const r = await fetch(`/api/students/${id}/monthly-history`, { credentials: "include" }); return r.json(); },
    enabled: !!id,
    refetchOnWindowFocus: true,
  });

  if (sLoad) return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
  if (!student || student.error) return (
    <div className="flex flex-col items-center justify-center h-64 gap-4">
      <AlertCircle className="h-12 w-12 text-muted-foreground opacity-40" />
      <p className="text-muted-foreground">O'quvchi topilmadi</p>
      <Button onClick={() => navigate("/oquvchilar")}>Orqaga</Button>
    </div>
  );

  const payList: any[] = payments?.data || [];
  const attList: any[] = attendance?.data || [];
  const examList: any[] = exams?.data || [];
  const historyList: any[] = historyData?.data || [];
  const monthlyMonths: any[] = monthlyHistory?.months || [];
  const histMonthlyFee: number = monthlyHistory?.monthlyFee || 0;
  const histDailyRate: number = monthlyHistory?.dailyRate || 0;
  const histOpeningBalance: number = monthlyHistory?.openingBalance || 0;
  // newest first for display
  const periodsNewest: any[] = [...monthlyMonths].reverse();

  const totalPaid = payList.reduce((s: number, p: any) => s + parseFloat(p.amount), 0);
  const presentDays = attList.filter((a: any) => a.status === "present").length;
  const absentDays = attList.filter((a: any) => a.status === "absent").length;
  const attendancePct = attList.length > 0 ? Math.round(presentDays / attList.length * 100) : 0;
  const avgExamPct = examList.length > 0 ? Math.round(examList.reduce((s: number, e: any) => s + e.percentage, 0) / examList.length) : 0;

  // Yangi balans formulasi: Balans = boshlang'ich + jami_to'lovlar - (kelgan_kunlar × kunlik_tarif)
  const monthlyFee = (student.customMonthlyFee ?? student.courseMonthlyFee ?? student.monthlyFee ?? 0);
  const weeklyDays = student.weeklyDays ?? 5;
  const openingBalance = parseFloat(student.openingBalance ?? "0") || 0;
  const avgDaysPerMonth = weeklyDays === 3 ? 12 : 20;
  const dailyRate = monthlyFee > 0 ? monthlyFee / avgDaysPerMonth : 0;
  const balance = openingBalance + totalPaid - presentDays * dailyRate;
  const netDebt = balance < 0 ? Math.abs(balance) : 0;
  const netCredit = balance > 0 ? balance : 0;
  const totalHours = presentDays * 2;

  const statusColor: Record<string, string> = { active: "bg-green-500", stopped: "bg-red-500", graduated: "bg-blue-500" };
  const statusLabel: Record<string, string> = { active: "Faol", stopped: "To'xtatilgan", graduated: "Bitirgan" };
  const attColor: Record<string, string> = { present: "bg-green-500", absent: "bg-red-500", excused: "bg-yellow-500" };
  const attLabel: Record<string, string> = { present: "Keldi", absent: "Kelmadi", excused: "Sababli" };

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

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate("/oquvchilar")}><ArrowLeft className="h-5 w-5" /></Button>
        <h1 className="text-2xl font-bold">O'quvchi profili</h1>
      </div>

      {/* Profile card */}
      <div className="border rounded-xl p-6 bg-card shadow-sm">
        <div className="flex items-start gap-4 flex-wrap">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground text-2xl font-bold">
            {student.fullName?.charAt(0)}
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-bold">{student.fullName}</h2>
              <Badge className={`${statusColor[student.status] || "bg-gray-500"} text-white`}>{statusLabel[student.status] || student.status}</Badge>
            </div>
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm text-muted-foreground">
              <div className="flex items-center gap-1"><Phone className="h-4 w-4" />{student.phone}</div>
              <div className="flex items-center gap-1"><BookOpen className="h-4 w-4" />{student.courseName}</div>
              <div className="flex items-center gap-1"><User className="h-4 w-4" />{student.teacherName}</div>
              <div>Smena: <span className="font-medium text-foreground">{student.shift}</span></div>
              <div>Boshlagan: <span className="font-medium text-foreground">{student.startDate}</span></div>
              <div>Jadval: <span className="font-medium text-foreground">{student.weeklyDays === 3 ? "3 kun/hafta" : "5 kun/hafta"}</span></div>
            </div>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="border rounded-lg p-4 bg-card text-center">
          <p className="text-2xl font-bold text-green-600">{formatMoney(totalPaid)}</p>
          <p className="text-xs text-muted-foreground mt-1">Jami to'langan</p>
        </div>
        <div
          className="border rounded-lg p-4 bg-card text-center cursor-help"
          title={`To'langan: ${formatMoney(totalPaid)}\nKelgan: ${presentDays} kun × ${formatMoney(Math.round(dailyRate))} = ${formatMoney(Math.round(presentDays * dailyRate))}`}
        >
          {netDebt > 0 ? (
            <p className="text-2xl font-bold text-red-500">−{formatMoney(Math.round(netDebt))}</p>
          ) : (
            <p className="text-2xl font-bold text-blue-600">+{formatMoney(Math.round(netCredit))}</p>
          )}
          <p className="text-xs text-muted-foreground mt-1">{netDebt > 0 ? "Qarz" : "Ortiqcha to'lov"}</p>
        </div>
        <div className="border rounded-lg p-4 bg-card text-center">
          <p className="text-2xl font-bold">{presentDays}</p>
          <p className="text-xs text-muted-foreground mt-1">Jami kelgan kun</p>
        </div>
        <div className="border rounded-lg p-4 bg-card text-center">
          <p className="text-2xl font-bold text-blue-600">{totalHours}</p>
          <p className="text-xs text-muted-foreground mt-1">Jami soat</p>
        </div>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="periods">
        <TabsList className="flex-wrap h-auto gap-1">
          <TabsTrigger value="periods" className="gap-1">
            <Calendar className="h-4 w-4" />Oylik hisob-kitob
            {periodsNewest.length > 0 && <span className="ml-1 bg-primary text-primary-foreground rounded-full text-xs px-1.5">{periodsNewest.length}</span>}
          </TabsTrigger>
          <TabsTrigger value="payments" className="gap-1"><CreditCard className="h-4 w-4" />To'lovlar</TabsTrigger>
          <TabsTrigger value="attendance" className="gap-1"><CalendarCheck className="h-4 w-4" />Davomat</TabsTrigger>
          <TabsTrigger value="exams" className="gap-1"><ClipboardList className="h-4 w-4" />Imtihonlar</TabsTrigger>
          <TabsTrigger value="progress" className="gap-1"><TrendingUp className="h-4 w-4" />Tahlil</TabsTrigger>
          <TabsTrigger value="history" className="gap-1">
            <History className="h-4 w-4" />Tarix
            {historyList.length > 0 && <span className="ml-1 bg-primary text-primary-foreground rounded-full text-xs px-1.5">{historyList.length}</span>}
          </TabsTrigger>
        </TabsList>

        {/* === OYLIK HISOB-KITOB (YANGI FORMULA) === */}
        <TabsContent value="periods">
          {periodsLoad ? <div className="p-4"><Skeleton className="h-48 w-full" /></div> : (
            <>
              {/* Umumiy ko'rsatkichlar */}
              {periodsNewest.length > 0 && (
                <div className="mb-3 grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="border rounded-lg p-3 bg-card text-center">
                    <p className="text-sm font-semibold text-muted-foreground">Oylik to'lov</p>
                    <p className="text-lg font-bold">{formatMoney(histMonthlyFee)}</p>
                  </div>
                  <div className="border rounded-lg p-3 bg-card text-center">
                    <p className="text-sm font-semibold text-muted-foreground">Kunlik tarif</p>
                    <p className="text-lg font-bold">{formatMoney(histDailyRate)}</p>
                  </div>
                  <div className="border rounded-lg p-3 bg-card text-center">
                    <p className="text-sm font-semibold text-muted-foreground">Boshlang'ich</p>
                    <p className={`text-lg font-bold ${histOpeningBalance >= 0 ? "text-blue-600" : "text-red-500"}`}>
                      {histOpeningBalance >= 0 ? "+" : ""}{formatMoney(histOpeningBalance)}
                    </p>
                  </div>
                  <div className="border rounded-lg p-3 bg-card text-center">
                    <p className="text-sm font-semibold text-muted-foreground">Jami to'langan</p>
                    <p className="text-lg font-bold text-green-600">{formatMoney(totalPaid)}</p>
                  </div>
                  <div className="border rounded-lg p-3 bg-card text-center">
                    <p className="text-sm font-semibold text-muted-foreground">Joriy balans</p>
                    <p className={`text-lg font-bold ${netDebt > 0 ? "text-red-500" : netCredit > 0 ? "text-blue-600" : "text-green-600"}`}>
                      {netDebt > 0 ? `−${formatMoney(Math.round(netDebt))}` : netCredit > 0 ? `+${formatMoney(Math.round(netCredit))}` : "0"}
                    </p>
                  </div>
                </div>
              )}

              {periodsNewest.length === 0 ? (
                <div className="flex flex-col items-center justify-center text-muted-foreground py-12 gap-2 border rounded-md">
                  <Calendar className="h-8 w-8 opacity-30" />
                  <p className="text-sm">Hali davomat yoki to'lov ma'lumotlari yo'q</p>
                </div>
              ) : (
                <div className="border rounded-md overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="text-xs">
                        <TableHead className="whitespace-nowrap">Oy</TableHead>
                        <TableHead className="text-center whitespace-nowrap text-green-600">Kelgan</TableHead>
                        <TableHead className="text-center whitespace-nowrap text-red-500">Kelmagan</TableHead>
                        <TableHead className="text-right whitespace-nowrap">Bu oy to'langan</TableHead>
                        <TableHead className="text-right whitespace-nowrap">Bu oy hisoblangan</TableHead>
                        <TableHead className="text-right whitespace-nowrap font-bold">Kumulyativ balans</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {periodsNewest.map((p: any) => {
                        const bal = p.cumulativeBalance;
                        return (
                          <TableRow key={p.month} className={
                            bal < 0 ? "bg-red-50/40 dark:bg-red-950/10" :
                            bal > 0 ? "bg-blue-50/40 dark:bg-blue-950/10" : ""
                          }>
                            <TableCell className="font-medium whitespace-nowrap">{p.month}</TableCell>
                            <TableCell className="text-center">
                              <span className="font-medium text-green-600">{p.presentDays}</span>
                              {p.excusedDays > 0 && <span className="text-yellow-600 text-xs ml-1">+{p.excusedDays}s</span>}
                            </TableCell>
                            <TableCell className="text-center text-red-500">{p.absentDays || "—"}</TableCell>
                            <TableCell className="text-right text-green-600 font-medium text-sm">
                              {p.monthPaid > 0 ? formatMoney(p.monthPaid) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell className="text-right text-sm">
                              {p.owedThisMonth > 0 ? formatMoney(p.owedThisMonth) : <span className="text-muted-foreground">—</span>}
                            </TableCell>
                            <TableCell className="text-right font-bold text-sm">
                              {bal < 0
                                ? <span className="text-red-500">−{formatMoney(Math.abs(bal))}</span>
                                : bal > 0
                                ? <span className="text-blue-600">+{formatMoney(bal)}</span>
                                : <span className="text-green-600">0</span>}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}

              <div className="mt-3 p-3 bg-muted/50 rounded-lg text-xs text-muted-foreground">
                <p><strong>Kumulyativ balans</strong> = Boshlang'ich + Jami to'langan − (Jami kelgan × Kunlik tarif)</p>
                <p className="mt-1 text-red-500">Manfiy = qarz &nbsp;|&nbsp; <span className="text-blue-600">Musbat = ortiqcha to'lov</span></p>
              </div>
            </>
          )}
        </TabsContent>

        {/* === TO'LOVLAR === */}
        <TabsContent value="payments">
          <div className="border rounded-md">
            {pLoad ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : (
              payList.length === 0 ? (
                <div className="text-center text-muted-foreground py-10">To'lovlar yo'q</div>
              ) : (
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Sana</TableHead><TableHead>Summa</TableHead><TableHead>Tur</TableHead><TableHead>Izoh</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {payList.map((p: any) => (
                      <TableRow key={p.id}>
                        <TableCell>{p.date ? new Date(p.date + 'T12:00:00').toLocaleDateString('ru-RU') : '—'}</TableCell>
                        <TableCell className="font-medium text-green-600">{formatMoney(parseFloat(p.amount))}</TableCell>
                        <TableCell>
                          <Badge variant="outline">{p.paymentType === "cash" ? "Naqd" : p.paymentType === "card" ? "Karta" : p.paymentType === "click" ? "Click" : p.paymentType === "payme" ? "Payme" : p.paymentType}</Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-sm">{p.note || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )
            )}
          </div>
        </TabsContent>

        {/* === DAVOMAT === */}
        <TabsContent value="attendance">
          <div className="border rounded-md">
            {aLoad ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : (
              attList.length === 0 ? (
                <div className="text-center text-muted-foreground py-10">Davomat ma'lumotlari yo'q</div>
              ) : (
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Sana</TableHead><TableHead>Smena</TableHead><TableHead>Holati</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {attList.slice(0, 60).map((a: any) => (
                      <TableRow key={a.id}>
                        <TableCell>{a.date}</TableCell>
                        <TableCell>{a.shift}</TableCell>
                        <TableCell>
                          <Badge className={`${attColor[a.status] || "bg-gray-500"} text-white text-xs`}>{attLabel[a.status] || a.status}</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )
            )}
          </div>
        </TabsContent>

        {/* === IMTIHONLAR === */}
        <TabsContent value="exams">
          <div className="border rounded-md">
            {eLoad ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : (
              examList.length === 0 ? (
                <div className="text-center text-muted-foreground py-10">Imtihon natijalari yo'q</div>
              ) : (
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Imtihon</TableHead><TableHead>Sana</TableHead><TableHead>Ball</TableHead><TableHead>Foiz</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {examList.map((e: any) => (
                      <TableRow key={e.id}>
                        <TableCell className="font-medium">{e.title}</TableCell>
                        <TableCell>{e.date}</TableCell>
                        <TableCell>{e.score} / {e.maxScore}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Progress value={e.percentage} className="h-2 w-20" />
                            <span className="text-sm font-medium">{e.percentage}%</span>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )
            )}
          </div>
        </TabsContent>

        {/* === TARIX === */}
        <TabsContent value="history">
          <div className="border rounded-md">
            {hLoad ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : (
              historyList.length === 0 ? (
                <div className="flex flex-col items-center justify-center text-muted-foreground py-12 gap-2">
                  <History className="h-8 w-8 opacity-30" />
                  <p className="text-sm">Hali hech qanday o'zgarish kiritilmagan</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Sana</TableHead>
                      <TableHead>Maydon</TableHead>
                      <TableHead>Eski</TableHead>
                      <TableHead className="w-6"></TableHead>
                      <TableHead>Yangi</TableHead>
                      <TableHead>Kim</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {historyList.map((h: any) => (
                      <TableRow key={h.id}>
                        <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                          {h.changedAt ? new Date(h.changedAt).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
                        </TableCell>
                        <TableCell><Badge variant="outline" className="text-xs">{h.field}</Badge></TableCell>
                        <TableCell className="text-sm text-red-500 line-through">{h.oldValue || '—'}</TableCell>
                        <TableCell className="text-center text-muted-foreground"><ArrowRight className="h-3 w-3 inline" /></TableCell>
                        <TableCell className="text-sm text-green-600 font-medium">{h.newValue || '—'}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{h.changedBy || 'admin'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )
            )}
          </div>
        </TabsContent>

        {/* === TAHLIL === */}
        <TabsContent value="progress">
          <div className="space-y-4">
            <div className="border rounded-lg p-4 bg-card">
              <h3 className="font-semibold mb-3">Davomat tahlili</h3>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span>Kelgan kunlar</span>
                  <span className="font-medium">{presentDays} kun ({attendancePct}%)</span>
                </div>
                <Progress value={attendancePct} className="h-3" />
                <div className="flex gap-4 text-xs text-muted-foreground">
                  <span className="text-green-600">Keldi: {presentDays}</span>
                  <span className="text-red-500">Kelmadi: {absentDays}</span>
                  <span className="text-yellow-500">Sababli: {attList.filter((a: any) => a.status === "excused").length}</span>
                </div>
              </div>
            </div>

            <div className="border rounded-lg p-4 bg-card">
              <h3 className="font-semibold mb-3">Moliyaviy holat</h3>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span>Jami to'langan</span><span className="font-medium text-green-600">{formatMoney(totalPaid)}</span></div>
                <div className="flex justify-between"><span>Joriy qarz</span><span className={`font-medium ${netDebt > 0 ? "text-red-500" : "text-green-600"}`}>{formatMoney(Math.round(netDebt))}</span></div>
                <div className="flex justify-between"><span>Ortiqcha to'lov</span><span className={`font-medium ${netCredit > 0 ? "text-blue-600" : "text-muted-foreground"}`}>{formatMoney(Math.round(netCredit))}</span></div>
                <div className="flex justify-between"><span>Jami kelgan kun</span><span className="font-medium">{presentDays}</span></div>
                <div className="flex justify-between"><span>Jami o'qigan soat</span><span className="font-medium text-blue-600">{totalHours} soat</span></div>
                <div className="flex justify-between"><span>Kunlik tarif</span><span className="font-medium">{formatMoney(Math.round(dailyRate))} so'm/kun</span></div>
              </div>
            </div>

            {examList.length > 0 && (
              <div className="border rounded-lg p-4 bg-card">
                <h3 className="font-semibold mb-3">Imtihon natijalari</h3>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span>O'rtacha ball</span>
                    <span className="font-medium">{avgExamPct}%</span>
                  </div>
                  <Progress value={avgExamPct} className="h-3" />
                  <p className="text-xs text-muted-foreground">{examList.length} ta imtihon</p>
                </div>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
