import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useGetDashboardStats, useGetUpcomingPayments } from "@workspace/api-client-react";
import {
  Users,
  GraduationCap,
  CreditCard,
  Receipt,
  TrendingUp,
  Award,
  AlertCircle
} from "lucide-react";
import { format } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/utils";

export default function Dashboard() {
  const { data: stats, isLoading: statsLoading } = useGetDashboardStats();
  const { data: upcomingPayments, isLoading: upcomingLoading } = useGetUpcomingPayments();

  const statCards = [
    {
      title: "Jami o'quvchilar",
      value: stats?.totalStudents ?? 0,
      icon: Users,
      color: "text-blue-500",
    },
    {
      title: "Faol o'quvchilar",
      value: stats?.activeStudents ?? 0,
      icon: GraduationCap,
      color: "text-green-500",
    },
    {
      title: "Bitirganlar",
      value: stats?.graduates ?? 0,
      icon: Award,
      color: "text-purple-500",
    },
    {
      title: "Jami to'lovlar",
      value: formatMoney(stats?.totalPayments ?? 0),
      icon: CreditCard,
      color: "text-emerald-500",
    },
    {
      title: "Jami xarajatlar",
      value: formatMoney(stats?.totalExpenses ?? 0),
      icon: Receipt,
      color: "text-orange-500",
    },
    {
      title: "Sof foyda",
      value: formatMoney(stats?.netProfit ?? 0),
      icon: TrendingUp,
      color: "text-teal-500",
    },
    {
      title: "Qarzdorlar",
      value: stats?.debtors ?? 0,
      icon: AlertCircle,
      color: "text-destructive",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground">
          O'quv markazining umumiy statistikasi va asosiy ko'rsatkichlari.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {statCards.map((card, i) => (
          <Card key={i}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">{card.title}</CardTitle>
              <card.icon className={`h-4 w-4 ${card.color}`} />
            </CardHeader>
            <CardContent>
              {statsLoading ? (
                <Skeleton className="h-7 w-20" />
              ) : (
                <div className="text-2xl font-bold">{card.value}</div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Qarzdor o'quvchilar</CardTitle>
        </CardHeader>
        <CardContent>
          {upcomingLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : upcomingPayments && upcomingPayments.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>F.I.Sh</TableHead>
                  <TableHead>Kurs</TableHead>
                  <TableHead>Smena</TableHead>
                  <TableHead className="text-right">Qarz miqdori</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {upcomingPayments.map((payment, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-medium">{payment.fullName}</TableCell>
                    <TableCell>{payment.courseName}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{payment.shift}</Badge>
                    </TableCell>
                    <TableCell className="text-right font-medium text-destructive">
                      {formatMoney(payment.debt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <CreditCard className="h-12 w-12 text-muted-foreground/50 mb-4" />
              <p className="text-lg font-medium">Barcha to'lovlar amalga oshirilgan</p>
              <p className="text-sm text-muted-foreground">
                Hozirda qarzdor o'quvchilar yo'q.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
