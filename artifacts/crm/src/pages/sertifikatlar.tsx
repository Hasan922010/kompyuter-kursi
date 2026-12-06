import { useState, useMemo, useRef } from "react";
import { 
  useGetEligibleStudents, 
  useGetCertificates, 
  useCreateCertificate,
  useDeleteCertificate,
  useGetSettings,
  useUpdateSettings,
  getGetCertificatesQueryKey,
  getGetEligibleStudentsQueryKey,
  getGetSettingsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Award, CheckSquare, Square, Printer, Filter, Upload, ImageIcon, Trash2, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { format } from "date-fns";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { escapeHtml } from "@/lib/utils";

type FilterType = "all" | "diploma" | "certificate" | "insufficient" | "age_above_14" | "age_14_or_under" | "graduated";

const FILTER_LABELS: Record<FilterType, string> = {
  all: "Barchasi",
  diploma: "Diplom oladiganlar",
  certificate: "Sertifikat oladiganlar",
  insufficient: "Davomadi yetarli emas",
  age_above_14: "Yoshi 14 dan yuqori",
  age_14_or_under: "Yoshi 14 yoki kichik",
  graduated: "Bitirganlar",
};

async function uploadFile(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/upload", { method: "POST", body: form, credentials: "include" });
  if (!res.ok) throw new Error("Yuklash muvaffaqiyatsiz");
  const data = await res.json();
  return data.url as string;
}

function printWithTemplate(cert: any, templateUrl: string, orgName: string) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    const canvas = document.createElement("canvas");
    const SCALE = 2;
    canvas.width = img.naturalWidth * SCALE;
    canvas.height = img.naturalHeight * SCALE;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(SCALE, SCALE);
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight);

    const W = img.naturalWidth;
    const H = img.naturalHeight;

    // --- overlay text ---
    ctx.textAlign = "center";

    // Student name — large, bold, center ~45% from top
    ctx.font = `bold ${Math.round(W * 0.045)}px 'Arial', sans-serif`;
    ctx.fillStyle = "#1a1a2e";
    ctx.fillText(cert.studentName, W / 2, H * 0.45);

    // Course name — medium, center ~56%
    ctx.font = `${Math.round(W * 0.028)}px 'Arial', sans-serif`;
    ctx.fillStyle = "#374151";
    ctx.fillText(cert.courseName + " kursi", W / 2, H * 0.565);

    // Date — small, left side ~78%
    ctx.font = `${Math.round(W * 0.022)}px 'Arial', sans-serif`;
    ctx.fillStyle = "#374151";
    ctx.textAlign = "left";
    ctx.fillText(format(new Date(cert.issuedDate), "dd.MM.yyyy"), W * 0.08, H * 0.8);

    // Cert number — small, right side ~78%
    ctx.textAlign = "right";
    ctx.fillText(`№: ${cert.certificateNumber || cert.id}`, W * 0.92, H * 0.8);

    const dataUrl = canvas.toDataURL("image/png");
    const pw = window.open("", "", "width=1000,height=800");
    if (!pw) return;
    pw.document.write(`<html><head><title>${cert.certificateType === "diploma" ? "Diplom" : "Sertifikat"}</title>
      <style>body{margin:0;display:flex;justify-content:center;align-items:center;min-height:100vh;background:#f1f5f9}
      img{max-width:100%;max-height:100vh;object-fit:contain}
      @media print{body{background:white}img{width:100%;height:auto}}</style></head>
      <body><img src="${dataUrl}" /></body></html>`);
    pw.document.close();
    pw.focus();
    setTimeout(() => { pw.print(); }, 600);
  };
  img.onerror = () => printDefaultCertificate(cert, orgName);
  img.src = templateUrl;
}

function printDefaultCertificate(cert: any, orgName: string) {
  const certContent = `
    <div style="font-family:Arial,sans-serif;max-width:800px;margin:0 auto;padding:40px;border:10px solid #1e293b;text-align:center;background:#f8fafc;position:relative;">
      <div style="position:absolute;top:20px;right:20px;font-size:12px;color:#64748b;">№: ${escapeHtml(cert.certificateNumber || cert.id)}</div>
      <h1 style="color:#0f172a;font-size:48px;margin-bottom:10px;text-transform:uppercase;">
        ${cert.certificateType === "diploma" ? "DIPLOM" : "SERTIFIKAT"}
      </h1>
      <p style="font-size:18px;color:#64748b;margin-bottom:40px;">${escapeHtml(orgName)} tomonidan berildi</p>
      <h2 style="font-size:32px;color:#1e293b;margin-bottom:20px;">${escapeHtml(cert.studentName)}</h2>
      <p style="font-size:20px;line-height:1.6;margin-bottom:40px;">
        Ushbu hujjat tasdiqlaydiki, yuqorida ismi keltirilgan shaxs <strong>${escapeHtml(cert.courseName)}</strong> kursini muvaffaqiyatli tamomladi.
      </p>
      <div style="display:flex;justify-content:space-between;margin-top:60px;border-top:1px solid #cbd5e1;padding-top:20px;">
        <div><p style="margin:0;font-weight:bold;">Berilgan sana:</p><p style="margin:5px 0 0;">${escapeHtml(format(new Date(cert.issuedDate), "dd.MM.yyyy"))}</p></div>
        <div><p style="margin:0;font-weight:bold;">Direktor:</p><p style="margin:5px 0 0;font-family:'Brush Script MT',cursive;font-size:24px;">Imzo</p></div>
      </div>
    </div>`;
  const pw = window.open("", "", "width=1000,height=800");
  if (!pw) return;
  pw.document.write(`<html><head><title>${cert.certificateType === "diploma" ? "Diplom" : "Sertifikat"}</title></head><body style="display:flex;justify-content:center;align-items:center;height:100vh;margin:0;">${certContent}</body></html>`);
  pw.document.close();
  pw.focus();
  setTimeout(() => { pw.print(); pw.close(); }, 500);
}

export default function Sertifikatlar() {
  const [selectedStudents, setSelectedStudents] = useState<number[]>([]);
  const [activeFilter, setActiveFilter] = useState<FilterType>("all");
  const [uploadingDiploma, setUploadingDiploma] = useState(false);
  const [uploadingCert, setUploadingCert] = useState(false);
  const diplomaInputRef = useRef<HTMLInputElement>(null);
  const certInputRef = useRef<HTMLInputElement>(null);

  const { data: allStudents, isLoading: isEligibleLoading } = useGetEligibleStudents();
  const { data: certificates, isLoading: isCertificatesLoading } = useGetCertificates();
  const { data: settings } = useGetSettings();
  const updateSettings = useUpdateSettings();

  const createCertificate = useCreateCertificate();
  const deleteCertificate = useDeleteCertificate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const orgName = settings?.organizationName ?? "Kompyuter O'quv Markazi";
  const diplomaTemplateUrl = settings?.diplomaTemplateUrl;
  const certificateTemplateUrl = settings?.certificateTemplateUrl;

  const filteredStudents = useMemo(() => {
    if (!allStudents) return [];
    switch (activeFilter) {
      case "diploma": return allStudents.filter(s => s.certificateType === "diploma");
      case "certificate": return allStudents.filter(s => s.certificateType === "certificate");
      case "insufficient": return allStudents.filter(s => !s.certificateType);
      case "age_above_14": return allStudents.filter(s => s.age > 14);
      case "age_14_or_under": return allStudents.filter(s => s.age <= 14);
      case "graduated": return allStudents.filter(s => s.status === "graduated");
      default: return allStudents;
    }
  }, [allStudents, activeFilter]);

  const eligibleFiltered = filteredStudents.filter(s => !!s.certificateType);

  const toggleStudent = (id: number) => {
    setSelectedStudents(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const toggleAll = () => {
    if (selectedStudents.length === eligibleFiltered.length && eligibleFiltered.length > 0) {
      setSelectedStudents([]);
    } else {
      setSelectedStudents(eligibleFiltered.map(s => s.studentId));
    }
  };

  const handleCreateCertificates = () => {
    if (selectedStudents.length === 0) {
      toast({ title: "O'quvchilarni tanlang", variant: "destructive" });
      return;
    }
    createCertificate.mutate(
      { data: { studentIds: selectedStudents, issuedDate: new Date().toISOString().split("T")[0] } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetCertificatesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetEligibleStudentsQueryKey() });
          setSelectedStudents([]);
          toast({ title: "Sertifikatlar yaratildi" });
        },
        onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
      }
    );
  };

  const handlePrint = (cert: any) => {
    const templateUrl = cert.certificateType === "diploma" ? diplomaTemplateUrl : certificateTemplateUrl;
    if (templateUrl) {
      printWithTemplate(cert, templateUrl, orgName);
    } else {
      printDefaultCertificate(cert, orgName);
    }
  };

  const handleDeleteCert = (id: number) => {
    if (!confirm("Bu sertifikatni o'chirishni xohlaysizmi?")) return;
    deleteCertificate.mutate({ id }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetCertificatesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetEligibleStudentsQueryKey() });
        toast({ title: "Sertifikat o'chirildi" });
      },
      onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
    });
  };

  const handleTemplateUpload = async (file: File, type: "diploma" | "certificate") => {
    if (type === "diploma") setUploadingDiploma(true);
    else setUploadingCert(true);
    try {
      const url = await uploadFile(file);
      await updateSettings.mutateAsync({
        data: type === "diploma" ? { diplomaTemplateUrl: url } : { certificateTemplateUrl: url },
      });
      queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
      toast({ title: `${type === "diploma" ? "Diplom" : "Sertifikat"} shabloni yuklandi` });
    } catch {
      toast({ title: "Yuklash xatoligi", variant: "destructive" });
    } finally {
      if (type === "diploma") setUploadingDiploma(false);
      else setUploadingCert(false);
    }
  };

  const handleRemoveTemplate = async (type: "diploma" | "certificate") => {
    try {
      await updateSettings.mutateAsync({
        data: type === "diploma" ? { diplomaTemplateUrl: "" } : { certificateTemplateUrl: "" },
      });
      queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
      toast({ title: "Shablon o'chirildi" });
    } catch {
      toast({ title: "Xatolik", variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Diplom va Sertifikatlar</h1>
        <p className="text-muted-foreground">O'quvchilarga sertifikat va diplomlar berish.</p>
      </div>

      <Tabs defaultValue="eligible" className="w-full">
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="eligible" className="flex-1 sm:flex-none">Sertifikat olishi mumkin</TabsTrigger>
          <TabsTrigger value="issued" className="flex-1 sm:flex-none">Berilgan hujjatlar</TabsTrigger>
          <TabsTrigger value="templates" className="flex-1 sm:flex-none">Shablonlar</TabsTrigger>
        </TabsList>

        {/* ── ELIGIBLE TAB ── */}
        <TabsContent value="eligible" className="space-y-4 pt-4">
          <div className="flex flex-wrap gap-2 items-center">
            <Filter className="h-4 w-4 text-muted-foreground flex-shrink-0" />
            {(Object.keys(FILTER_LABELS) as FilterType[]).map(filter => (
              <Button
                key={filter}
                variant={activeFilter === filter ? "default" : "outline"}
                size="sm"
                onClick={() => { setActiveFilter(filter); setSelectedStudents([]); }}
              >
                {FILTER_LABELS[filter]}
                {allStudents && (
                  <span className="ml-1 text-xs opacity-70">
                    ({filter === "all" ? allStudents.length
                      : filter === "diploma" ? allStudents.filter(s => s.certificateType === "diploma").length
                      : filter === "certificate" ? allStudents.filter(s => s.certificateType === "certificate").length
                      : filter === "insufficient" ? allStudents.filter(s => !s.certificateType).length
                      : filter === "age_above_14" ? allStudents.filter(s => s.age > 14).length
                      : filter === "age_14_or_under" ? allStudents.filter(s => s.age <= 14).length
                      : allStudents.filter(s => s.status === "graduated").length})
                  </span>
                )}
              </Button>
            ))}
          </div>

          <div className="flex justify-between items-center bg-muted/50 p-4 rounded-md">
            <div>
              <p className="font-medium">Tanlangan: {selectedStudents.length} ta o'quvchi</p>
              <p className="text-sm text-muted-foreground">{FILTER_LABELS[activeFilter]}</p>
            </div>
            <Button onClick={handleCreateCertificates} disabled={selectedStudents.length === 0 || createCertificate.isPending}>
              <Award className="mr-2 h-4 w-4" /> Yaratish
            </Button>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>O'quvchilar ro'yxati</CardTitle>
              <CardDescription>
                Diplom (14 yoshdan yuqori, 60+ kun) yoki Sertifikat (14 yosh yoki kichik / 40+ kun) olish huquqiga ega o'quvchilar
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[50px]">
                      <button onClick={toggleAll} className="focus:outline-none">
                        {eligibleFiltered.length > 0 && selectedStudents.length === eligibleFiltered.length
                          ? <CheckSquare className="h-5 w-5 text-primary" />
                          : <Square className="h-5 w-5 text-muted-foreground" />}
                      </button>
                    </TableHead>
                    <TableHead>F.I.Sh</TableHead>
                    <TableHead>Kurs</TableHead>
                    <TableHead>Yoshi</TableHead>
                    <TableHead className="text-center">Davomat (kun)</TableHead>
                    <TableHead>Hujjat turi</TableHead>
                    <TableHead>Sabab</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isEligibleLoading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <TableRow key={i}>
                        {Array.from({ length: 7 }).map((__, j) => (
                          <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                        ))}
                      </TableRow>
                    ))
                  ) : filteredStudents && filteredStudents.length > 0 ? (
                    filteredStudents.map((student) => {
                      const isEligible = !!student.certificateType;
                      return (
                        <TableRow key={student.studentId} className={!isEligible ? "opacity-60" : ""}>
                          <TableCell>
                            {isEligible ? (
                              <button onClick={() => toggleStudent(student.studentId)} className="focus:outline-none">
                                {selectedStudents.includes(student.studentId)
                                  ? <CheckSquare className="h-5 w-5 text-primary" />
                                  : <Square className="h-5 w-5 text-muted-foreground" />}
                              </button>
                            ) : <span className="text-muted-foreground">—</span>}
                          </TableCell>
                          <TableCell className="font-medium">{student.fullName}</TableCell>
                          <TableCell>{student.courseName}</TableCell>
                          <TableCell className="text-center">{student.age}</TableCell>
                          <TableCell className="text-center font-bold text-primary">{student.attendanceDays}</TableCell>
                          <TableCell>
                            {student.certificateType ? (
                              <Badge variant={student.certificateType === "diploma" ? "default" : "secondary"}>
                                {student.certificateType === "diploma" ? "Diplom" : "Sertifikat"}
                              </Badge>
                            ) : <Badge variant="outline" className="text-muted-foreground">Yo'q</Badge>}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground max-w-[220px]">{student.reason}</TableCell>
                        </TableRow>
                      );
                    })
                  ) : (
                    <TableRow>
                      <TableCell colSpan={7} className="h-32 text-center">
                        <div className="flex flex-col items-center justify-center text-muted-foreground">
                          <Award className="h-8 w-8 mb-2 opacity-50" />
                          <p>Bu filterdagi o'quvchilar yo'q</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── ISSUED TAB ── */}
        <TabsContent value="issued" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Berilgan sertifikat va diplomlar</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Raqami</TableHead>
                    <TableHead>O'quvchi</TableHead>
                    <TableHead>Kurs</TableHead>
                    <TableHead>Tur</TableHead>
                    <TableHead>Sana</TableHead>
                    <TableHead className="text-right">Amallar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isCertificatesLoading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <TableRow key={i}>
                        {Array.from({ length: 6 }).map((__, j) => (
                          <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                        ))}
                      </TableRow>
                    ))
                  ) : certificates && certificates.length > 0 ? (
                    certificates.map((cert) => (
                      <TableRow key={cert.id}>
                        <TableCell className="font-mono text-sm">{cert.certificateNumber || cert.id}</TableCell>
                        <TableCell className="font-medium">{cert.studentName}</TableCell>
                        <TableCell>{cert.courseName}</TableCell>
                        <TableCell>
                          <Badge variant={cert.certificateType === "diploma" ? "default" : "secondary"}>
                            {cert.certificateType === "diploma" ? "Diplom" : "Sertifikat"}
                          </Badge>
                        </TableCell>
                        <TableCell>{format(new Date(cert.issuedDate), "dd.MM.yyyy")}</TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="icon" onClick={() => handlePrint(cert)} title="Chop etish">
                            <Printer className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" className="text-destructive" onClick={() => handleDeleteCert(cert.id)} title="O'chirish">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={6} className="h-32 text-center">
                        <div className="flex flex-col items-center justify-center text-muted-foreground">
                          <Award className="h-8 w-8 mb-2 opacity-50" />
                          <p>Hozircha hech qanday hujjat berilmagan</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── TEMPLATES TAB ── */}
        <TabsContent value="templates" className="pt-4 space-y-6">
          <div className="rounded-lg border bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 p-4 flex gap-3">
            <Info className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
            <div className="text-sm text-blue-800 dark:text-blue-300 space-y-1">
              <p className="font-medium">Shablon qanday ishlaydi?</p>
              <p>To'ldirilmagan (blank) diplom yoki sertifikat rasmini yuklang. Chop etishda o'quvchining ismi, kursi, sertifikat raqami va sana <strong>avtomatik ustiga yoziladi</strong>.</p>
              <p>Eng yaxshi natija uchun: PNG/JPG formatida, A4 o'lchamida (2480×3508 px), yozilishi kerak bo'lgan joylar bo'sh qoldirilgan shablon kiriting.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Diploma template */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Award className="h-5 w-5 text-yellow-600" /> Diplom shabloni
                </CardTitle>
                <CardDescription>14 yoshdan yuqori, 60+ kun davomad uchun</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {diplomaTemplateUrl ? (
                  <div className="space-y-3">
                    <div className="relative rounded-md overflow-hidden border bg-muted">
                      <img
                        src={diplomaTemplateUrl}
                        alt="Diplom shabloni"
                        className="w-full object-contain max-h-52"
                      />
                      <div className="absolute top-2 right-2">
                        <Badge className="bg-green-600 text-white">Yuklangan</Badge>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => diplomaInputRef.current?.click()}
                        disabled={uploadingDiploma}
                        className="flex-1"
                      >
                        <Upload className="mr-2 h-4 w-4" />
                        {uploadingDiploma ? "Yuklanmoqda..." : "Yangilash"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveTemplate("diploma")}
                        className="text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="border-2 border-dashed border-muted-foreground/30 rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
                    onClick={() => diplomaInputRef.current?.click()}
                  >
                    <ImageIcon className="h-10 w-10 mx-auto mb-3 text-muted-foreground/40" />
                    <p className="text-sm font-medium text-muted-foreground">
                      {uploadingDiploma ? "Yuklanmoqda..." : "Diplom shablonini yuklash"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">PNG yoki JPG, max 5MB</p>
                    <Button variant="outline" size="sm" className="mt-3" disabled={uploadingDiploma}>
                      <Upload className="mr-2 h-4 w-4" /> Fayl tanlash
                    </Button>
                  </div>
                )}
                <input
                  ref={diplomaInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleTemplateUpload(file, "diploma");
                    e.target.value = "";
                  }}
                />
              </CardContent>
            </Card>

            {/* Certificate template */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Award className="h-5 w-5 text-blue-600" /> Sertifikat shabloni
                </CardTitle>
                <CardDescription>14 yosh yoki kichik / 40+ kun davomad uchun</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {certificateTemplateUrl ? (
                  <div className="space-y-3">
                    <div className="relative rounded-md overflow-hidden border bg-muted">
                      <img
                        src={certificateTemplateUrl}
                        alt="Sertifikat shabloni"
                        className="w-full object-contain max-h-52"
                      />
                      <div className="absolute top-2 right-2">
                        <Badge className="bg-green-600 text-white">Yuklangan</Badge>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => certInputRef.current?.click()}
                        disabled={uploadingCert}
                        className="flex-1"
                      >
                        <Upload className="mr-2 h-4 w-4" />
                        {uploadingCert ? "Yuklanmoqda..." : "Yangilash"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveTemplate("certificate")}
                        className="text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="border-2 border-dashed border-muted-foreground/30 rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 hover:bg-muted/30 transition-colors"
                    onClick={() => certInputRef.current?.click()}
                  >
                    <ImageIcon className="h-10 w-10 mx-auto mb-3 text-muted-foreground/40" />
                    <p className="text-sm font-medium text-muted-foreground">
                      {uploadingCert ? "Yuklanmoqda..." : "Sertifikat shablonini yuklash"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">PNG yoki JPG, max 5MB</p>
                    <Button variant="outline" size="sm" className="mt-3" disabled={uploadingCert}>
                      <Upload className="mr-2 h-4 w-4" /> Fayl tanlash
                    </Button>
                  </div>
                )}
                <input
                  ref={certInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleTemplateUpload(file, "certificate");
                    e.target.value = "";
                  }}
                />
              </CardContent>
            </Card>
          </div>

          {/* Text overlay positions info */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Avtomatik yoziladigan ma'lumotlar</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                {[
                  { label: "O'quvchi ismi", pos: "Markazdan, tepadan 45%", bold: true },
                  { label: "Kurs nomi", pos: "Markazdan, tepadan 56%", bold: false },
                  { label: "Berilgan sana", pos: "Chap, pastdan 20%", bold: false },
                  { label: "Sertifikat №", pos: "O'ng, pastdan 20%", bold: false },
                ].map(item => (
                  <div key={item.label} className="rounded-md border p-3 space-y-1">
                    <p className="font-medium text-xs text-muted-foreground uppercase tracking-wide">{item.label}</p>
                    <p className="text-xs">{item.pos}</p>
                    {item.bold && <Badge variant="outline" className="text-xs">Qalin shrift</Badge>}
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-3">
                Shablon PNG/JPG formatida bo'lsa, matn avtomatik rasim ustiga yoziladi va chop etiladi. Shablon yuklanmagan bo'lsa, standart HTML dizayn ishlatiladi.
              </p>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
