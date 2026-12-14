import { useEffect, useState, useRef } from "react";
import {
  useGetSettings,
  useUpdateSettings,
  getGetSettingsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Save, Settings2, ShieldCheck, Palette, ImageIcon, Upload, X, Award,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { apiJson } from "@/lib/api";

const settingsSchema = z.object({
  appName: z.string().min(1, "Dastur nomi majburiy"),
  organizationName: z.string().min(1, "Tashkilot nomi majburiy"),
  primaryColor: z.string().optional(),
  backgroundColor: z.string().optional(),
  shifts: z.array(z.string()).optional(),
  certPrefix: z.string().optional(),
  certCounter: z.coerce.number().int().min(1).optional(),
  diplomaPrefix: z.string().optional(),
  diplomaCounter: z.coerce.number().int().min(1).optional(),
  certNumberLength: z.coerce.number().int().min(1).max(10).optional(),
});

type SettingsFormValues = z.infer<typeof settingsSchema>;

const DEFAULT_SIDEBAR_COLORS = {
  sidebarBgColor: "#1e293b",
  sidebarTextColor: "#94a3b8",
  sidebarActiveBgColor: "#3b82f6",
  sidebarActiveTextColor: "#ffffff",
  sidebarHoverBgColor: "#334155",
  sidebarHoverTextColor: "#f1f5f9",
  sidebarIconColor: "#64748b",
  sidebarBorderColor: "#334155",
};

const SIDEBAR_COLOR_LABELS: Record<string, string> = {
  sidebarBgColor: "Sidebar fon rangi",
  sidebarTextColor: "Sidebar matn rangi",
  sidebarActiveBgColor: "Faol menyu fon rangi",
  sidebarActiveTextColor: "Faol menyu matn rangi",
  sidebarHoverBgColor: "Hover fon rangi",
  sidebarHoverTextColor: "Hover matn rangi",
  sidebarIconColor: "Ikonka rangi",
  sidebarBorderColor: "Chegara rangi",
};

export default function Sozlanmalar() {
  const { data: settings, isLoading } = useGetSettings();
  const updateSettings = useUpdateSettings();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [sidebarColors, setSidebarColors] = useState<Record<string, string>>(DEFAULT_SIDEBAR_COLORS);
  const [logoUrl, setLogoUrl] = useState<string>("");
  const [bannerUrl, setBannerUrl] = useState<string>("");
  const [isUploadingStorage, setIsUploadingStorage] = useState(false);
  const uploadTypeRef = useRef<"logo" | "banner">("logo");

  const form = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      appName: "",
      organizationName: "",
      primaryColor: "",
      backgroundColor: "",
      shifts: ["08:00-10:00", "10:00-12:00", "13:00-15:00", "15:00-17:00"],
      certPrefix: "CERT",
      certCounter: 1,
      diplomaPrefix: "DIP",
      diplomaCounter: 1,
      certNumberLength: 4,
    },
  });

  useEffect(() => {
    if (settings) {
      form.reset({
        appName: settings.appName || "Kompyuter Markazi",
        organizationName: settings.organizationName || "",
        primaryColor: settings.primaryColor || "",
        backgroundColor: settings.backgroundColor || "",
        shifts: settings.shifts && settings.shifts.length > 0 ? settings.shifts : ["08:00-10:00", "10:00-12:00", "13:00-15:00", "15:00-17:00"],
        certPrefix: settings.certPrefix ?? "CERT",
        certCounter: settings.certCounter ?? 1,
        diplomaPrefix: settings.diplomaPrefix ?? "DIP",
        diplomaCounter: settings.diplomaCounter ?? 1,
        certNumberLength: settings.certNumberLength ?? 4,
      });
      setLogoUrl(settings.logoUrl || "");
      setBannerUrl(settings.bannerUrl || "");
      setSidebarColors({
        sidebarBgColor: settings.sidebarBgColor || DEFAULT_SIDEBAR_COLORS.sidebarBgColor,
        sidebarTextColor: settings.sidebarTextColor || DEFAULT_SIDEBAR_COLORS.sidebarTextColor,
        sidebarActiveBgColor: settings.sidebarActiveBgColor || DEFAULT_SIDEBAR_COLORS.sidebarActiveBgColor,
        sidebarActiveTextColor: settings.sidebarActiveTextColor || DEFAULT_SIDEBAR_COLORS.sidebarActiveTextColor,
        sidebarHoverBgColor: settings.sidebarHoverBgColor || DEFAULT_SIDEBAR_COLORS.sidebarHoverBgColor,
        sidebarHoverTextColor: settings.sidebarHoverTextColor || DEFAULT_SIDEBAR_COLORS.sidebarHoverTextColor,
        sidebarIconColor: settings.sidebarIconColor || DEFAULT_SIDEBAR_COLORS.sidebarIconColor,
        sidebarBorderColor: settings.sidebarBorderColor || DEFAULT_SIDEBAR_COLORS.sidebarBorderColor,
      });
    }
  }, [settings, form]);

  const handleUpload = async (file: File, type: "logo" | "banner") => {
    uploadTypeRef.current = type;
    setIsUploadingStorage(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const { url: serveUrl } = await apiJson<{ url: string }>("/api/upload", { method: "POST", body: formData });
      if (type === "logo") {
        setLogoUrl(serveUrl);
        updateSettings.mutate({ data: { logoUrl: serveUrl } }, {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
            toast({ title: "Logo saqlandi" });
          },
        });
      } else {
        setBannerUrl(serveUrl);
        updateSettings.mutate({ data: { bannerUrl: serveUrl } }, {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
            toast({ title: "Banner saqlandi" });
          },
        });
      }
    } catch {
      toast({ title: "Fayl yuklashda xatolik", variant: "destructive" });
    } finally {
      setIsUploadingStorage(false);
    }
  };

  const handleRemoveImage = (type: "logo" | "banner") => {
    if (type === "logo") {
      setLogoUrl("");
      updateSettings.mutate({ data: { logoUrl: "" } }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
          toast({ title: "Logo o'chirildi" });
        },
      });
    } else {
      setBannerUrl("");
      updateSettings.mutate({ data: { bannerUrl: "" } }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
          toast({ title: "Banner o'chirildi" });
        },
      });
    }
  };

  const onSubmit = (data: SettingsFormValues) => {
    updateSettings.mutate({ data }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
        toast({ title: "Sozlanmalar muvaffaqiyatli saqlandi" });
      },
      onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
    });
  };

  const handleSaveSidebarColors = () => {
    updateSettings.mutate({ data: { ...sidebarColors } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
        toast({ title: "Sidebar ranglari saqlandi" });
      },
      onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
    });
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Sozlanmalar</h1>
          <p className="text-muted-foreground">Tizim sozlanmalarini boshqarish.</p>
        </div>
        <Skeleton className="h-[400px] w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Sozlanmalar</h1>
        <p className="text-muted-foreground">Tizimning umumiy parametrlari, rollar va ko'rinish sozlanmalari.</p>
      </div>

      <Tabs defaultValue="general" className="w-full">
        <TabsList className="w-full sm:w-auto flex-wrap h-auto gap-1">
          <TabsTrigger value="general" className="flex-1 sm:flex-none">
            <Settings2 className="mr-2 h-4 w-4" /> Umumiy
          </TabsTrigger>
          <TabsTrigger value="brend" className="flex-1 sm:flex-none">
            <ImageIcon className="mr-2 h-4 w-4" /> Brend
          </TabsTrigger>
          <TabsTrigger value="sidebar" className="flex-1 sm:flex-none">
            <Palette className="mr-2 h-4 w-4" /> Sidebar
          </TabsTrigger>
          <TabsTrigger value="roles" className="flex-1 sm:flex-none">
            <ShieldCheck className="mr-2 h-4 w-4" /> Rollar
          </TabsTrigger>
        </TabsList>

        {/* GENERAL TAB */}
        <TabsContent value="general" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Asosiy Sozlanmalar</CardTitle>
              <CardDescription>Markaz nomi va o'quv smenalarini sozlash</CardDescription>
            </CardHeader>
            <CardContent>
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 max-w-2xl">
                  <FormField control={form.control} name="appName" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Dastur nomi (sidebar va login sahifasida ko'rinadi)</FormLabel>
                      <FormControl><Input {...field} placeholder="Kompyuter Markazi" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="organizationName" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Tashkilot rasmiy nomi (hujjatlarda ko'rinadi)</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <div className="space-y-4">
                    <Label>Smenalar ro'yxati</Label>
                    <div className="grid gap-2">
                      {form.watch("shifts")?.map((shift, index) => (
                        <div key={index} className="flex gap-2">
                          <Input
                            value={shift}
                            onChange={(e) => {
                              const ns = [...(form.watch("shifts") || [])];
                              ns[index] = e.target.value;
                              form.setValue("shifts", ns);
                            }}
                          />
                          <Button type="button" variant="outline" className="text-destructive"
                            onClick={() => {
                              const ns = [...(form.watch("shifts") || [])];
                              ns.splice(index, 1);
                              form.setValue("shifts", ns);
                            }}>
                            O'chirish
                          </Button>
                        </div>
                      ))}
                      <Button type="button" variant="secondary"
                        onClick={() => form.setValue("shifts", [...(form.watch("shifts") || []), "Yangi smena"])}>
                        Yangi smena qo'shish
                      </Button>
                    </div>
                  </div>
                  {/* CERTIFICATE & DIPLOMA NUMBERING */}
                  <div className="space-y-4 border rounded-lg p-4 bg-muted/30">
                    <div className="flex items-center gap-2">
                      <Award className="h-5 w-5 text-primary" />
                      <h3 className="font-semibold text-base">Sertifikat va Diplom Raqamlash</h3>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Yangi sertifikat/diplom berilganda avtomatik raqam yaratiladi.
                      Namuna: <span className="font-mono bg-background px-1 rounded border text-xs">
                        {(form.watch("certPrefix") || "CERT")}-{String(form.watch("certCounter") ?? 1).padStart(form.watch("certNumberLength") ?? 4, "0")}
                      </span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <FormField control={form.control} name="certPrefix" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Sertifikat prefiksi</FormLabel>
                          <FormControl><Input {...field} placeholder="CERT" className="font-mono" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="certCounter" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Keyingi tartib raqami (Sertifikat)</FormLabel>
                          <FormControl><Input {...field} type="number" min={1} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="certNumberLength" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Raqam uzunligi (nollar)</FormLabel>
                          <FormControl><Input {...field} type="number" min={1} max={10} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FormField control={form.control} name="diplomaPrefix" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Diplom prefiksi</FormLabel>
                          <FormControl><Input {...field} placeholder="DIP" className="font-mono" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="diplomaCounter" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Keyingi tartib raqami (Diplom)</FormLabel>
                          <FormControl><Input {...field} type="number" min={1} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Diplom namunasi: <span className="font-mono bg-background px-1 rounded border text-xs">
                        {(form.watch("diplomaPrefix") || "DIP")}-{String(form.watch("diplomaCounter") ?? 1).padStart(form.watch("certNumberLength") ?? 4, "0")}
                      </span>
                    </p>
                  </div>

                  <div className="pt-4 flex justify-end border-t">
                    <Button type="submit" disabled={updateSettings.isPending}>
                      <Save className="mr-2 h-4 w-4" /> Saqlash
                    </Button>
                  </div>
                </form>
              </Form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* BREND TAB */}
        <TabsContent value="brend" className="pt-4">
          <div className="space-y-6 max-w-2xl">
            <Card>
              <CardHeader>
                <CardTitle>Logo</CardTitle>
                <CardDescription>Sidebar va login sahifasida ko'rinadigan markaz logosi</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {logoUrl ? (
                    <div className="relative inline-block">
                      <img src={logoUrl} alt="Logo" className="h-24 w-auto rounded-lg border object-contain bg-muted" />
                      <button
                        onClick={() => handleRemoveImage("logo")}
                        className="absolute -top-2 -right-2 rounded-full bg-destructive text-destructive-foreground p-1 hover:bg-destructive/90"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex h-24 w-40 items-center justify-center rounded-lg border-2 border-dashed bg-muted">
                      <ImageIcon className="h-8 w-8 text-muted-foreground" />
                    </div>
                  )}
                  <div>
                    <Label htmlFor="logo-upload" className="cursor-pointer">
                      <Button asChild variant="outline" disabled={isUploadingStorage}>
                        <span>
                          <Upload className="mr-2 h-4 w-4" />
                          {isUploadingStorage && uploadTypeRef.current === "logo" ? "Yuklanmoqda..." : "Logo yuklash"}
                        </span>
                      </Button>
                    </Label>
                    <input
                      id="logo-upload"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleUpload(file, "logo");
                        e.target.value = "";
                      }}
                    />
                    <p className="text-xs text-muted-foreground mt-2">PNG, JPG, WEBP — max 5MB</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Login banneri</CardTitle>
                <CardDescription>Login sahifasining o'ng tomonida ko'rinadigan rasm</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {bannerUrl ? (
                    <div className="relative inline-block">
                      <img src={bannerUrl} alt="Banner" className="h-40 w-auto max-w-xs rounded-lg border object-cover bg-muted" />
                      <button
                        onClick={() => handleRemoveImage("banner")}
                        className="absolute -top-2 -right-2 rounded-full bg-destructive text-destructive-foreground p-1 hover:bg-destructive/90"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex h-40 w-64 items-center justify-center rounded-lg border-2 border-dashed bg-muted">
                      <ImageIcon className="h-10 w-10 text-muted-foreground" />
                    </div>
                  )}
                  <div>
                    <Label htmlFor="banner-upload" className="cursor-pointer">
                      <Button asChild variant="outline" disabled={isUploadingStorage}>
                        <span>
                          <Upload className="mr-2 h-4 w-4" />
                          {isUploadingStorage && uploadTypeRef.current === "banner" ? "Yuklanmoqda..." : "Banner yuklash"}
                        </span>
                      </Button>
                    </Label>
                    <input
                      id="banner-upload"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleUpload(file, "banner");
                        e.target.value = "";
                      }}
                    />
                    <p className="text-xs text-muted-foreground mt-2">PNG, JPG — max 5MB. Tavsiya: 1280×800px</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* SIDEBAR TAB */}
        <TabsContent value="sidebar" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Sidebar Sozlamalari</CardTitle>
              <CardDescription>Sidebar ranglari va ko'rinishini sozlash.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-2xl">
                {Object.entries(SIDEBAR_COLOR_LABELS).map(([key, label]) => (
                  <div key={key} className="space-y-2">
                    <Label htmlFor={key}>{label}</Label>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-md border border-input cursor-pointer overflow-hidden flex-shrink-0"
                        style={{ backgroundColor: sidebarColors[key] || "#ffffff" }}>
                        <input id={key} type="color" value={sidebarColors[key] || "#ffffff"}
                          onChange={(e) => setSidebarColors(prev => ({ ...prev, [key]: e.target.value }))}
                          className="w-full h-full opacity-0 cursor-pointer" />
                      </div>
                      <Input value={sidebarColors[key] || ""}
                        onChange={(e) => setSidebarColors(prev => ({ ...prev, [key]: e.target.value }))}
                        placeholder="#000000" className="font-mono text-sm" />
                    </div>
                  </div>
                ))}
              </div>
              <div className="pt-6 flex justify-between border-t mt-6">
                <Button type="button" variant="outline" onClick={() => setSidebarColors(DEFAULT_SIDEBAR_COLORS)}>
                  Asl holatga qaytarish
                </Button>
                <Button onClick={handleSaveSidebarColors} disabled={updateSettings.isPending}>
                  <Save className="mr-2 h-4 w-4" /> Saqlash
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ROLES TAB */}
        <TabsContent value="roles" className="pt-4">
          <Card>
            <CardHeader>
              <CardTitle>Tizim Rollari</CardTitle>
              <CardDescription>Foydalanuvchilarning huquqlari va ruxsatnomalari</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Rol</TableHead>
                    <TableHead>Ta'rifi</TableHead>
                    <TableHead>Ruxsatlar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell><Badge className="bg-primary">Admin</Badge></TableCell>
                    <TableCell>Tizimning to'liq boshqaruvchisi</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      Barcha bo'limlarga kirish, o'zgartirish, o'chirish, foydalanuvchilar boshqaruvi
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell><Badge variant="secondary">Operator</Badge></TableCell>
                    <TableCell>O'quv bo'limi xodimi</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      O'quvchilar, davomad, to'lovlar, hisobotlar. Sozlanmalar ko'rinmaydi.
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell><Badge variant="outline">O'qituvchi</Badge></TableCell>
                    <TableCell>Kurs o'qituvchisi</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      Faqat o'z guruhi davomatini belgilash va o'quvchilar ro'yxatini ko'rish
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
