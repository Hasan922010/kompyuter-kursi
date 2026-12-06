import { useEffect, useState, useRef } from "react";
import {
  useGetSettings,
  useUpdateSettings,
  getGetSettingsQueryKey,
  useGetUsers,
  useCreateUser,
  useUpdateUser,
  useDeleteUser,
  useUpdateUserStatus,
  getGetUsersQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Save, Settings2, ShieldCheck, Palette, UserPlus, Pencil, Trash2,
  Search, Users, ToggleLeft, ToggleRight, Eye, EyeOff, ImageIcon, Upload, X, Send, Award,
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
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";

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

const userSchema = z.object({
  username: z.string().min(3, "Login kamida 3 ta belgidan iborat bo'lsin"),
  password: z.string().optional(),
  fullName: z.string().min(2, "F.I.Sh kamida 2 ta belgidan iborat bo'lsin"),
  role: z.enum(["admin", "operator", "teacher"]),
  phone: z.string().optional(),
  status: z.enum(["active", "inactive"]).default("active"),
});

type UserFormValues = z.infer<typeof userSchema>;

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

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  operator: "Operator",
  teacher: "O'qituvchi",
};

export default function Sozlanmalar() {
  const { data: settings, isLoading } = useGetSettings();
  const updateSettings = useUpdateSettings();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { isAdmin } = useAuth();

  const [sidebarColors, setSidebarColors] = useState<Record<string, string>>(DEFAULT_SIDEBAR_COLORS);
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<string>("all");
  const [showUserDialog, setShowUserDialog] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [deletingUser, setDeletingUser] = useState<any>(null);
  const [showPassword, setShowPassword] = useState(false);

  const { data: usersData } = useGetUsers(
    { search: userSearch || undefined, role: userRoleFilter !== "all" ? userRoleFilter : undefined },
    { query: { enabled: isAdmin } as any }
  );

  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  const deleteUser = useDeleteUser();
  const updateUserStatus = useUpdateUserStatus();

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

  const userForm = useForm<UserFormValues>({
    resolver: zodResolver(userSchema),
    defaultValues: {
      username: "",
      password: "",
      fullName: "",
      role: "operator",
      phone: "",
      status: "active",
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
      const res = await fetch("/api/upload", { method: "POST", body: formData, credentials: "include" });
      if (!res.ok) throw new Error("Upload failed");
      const { url: serveUrl } = await res.json();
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

  const openAddUser = () => {
    setEditingUser(null);
    userForm.reset({ username: "", password: "", fullName: "", role: "operator", phone: "", status: "active" });
    setShowUserDialog(true);
  };

  const openEditUser = (user: any) => {
    setEditingUser(user);
    userForm.reset({
      username: user.username,
      password: "",
      fullName: user.fullName,
      role: user.role,
      phone: user.phone || "",
      status: user.status,
    });
    setShowUserDialog(true);
  };

  const handleUserSubmit = (data: UserFormValues) => {
    if (editingUser) {
      const payload: any = { ...data };
      if (!payload.password) delete payload.password;
      updateUser.mutate({ id: editingUser.id, data: payload }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetUsersQueryKey() });
          toast({ title: "Foydalanuvchi yangilandi" });
          setShowUserDialog(false);
        },
        onError: (err: any) => {
          const msg = err?.data?.error || "Xatolik yuz berdi";
          toast({ title: msg, variant: "destructive" });
        },
      });
    } else {
      if (!data.password || data.password.length < 6) {
        userForm.setError("password", { message: "Parol kamida 6 ta belgidan iborat bo'lsin" });
        return;
      }
      createUser.mutate({ data: data as any }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetUsersQueryKey() });
          toast({ title: "Foydalanuvchi qo'shildi" });
          setShowUserDialog(false);
        },
        onError: (err: any) => {
          const msg = err?.data?.error || "Xatolik yuz berdi";
          toast({ title: msg, variant: "destructive" });
        },
      });
    }
  };

  const handleDeleteUser = () => {
    if (!deletingUser) return;
    deleteUser.mutate({ id: deletingUser.id }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetUsersQueryKey() });
        toast({ title: "Foydalanuvchi o'chirildi" });
        setDeletingUser(null);
      },
      onError: () => toast({ title: "Xatolik yuz berdi", variant: "destructive" }),
    });
  };

  const handleToggleStatus = (user: any) => {
    const newStatus = user.status === "active" ? "inactive" : "active";
    updateUserStatus.mutate({ id: user.id, data: { status: newStatus } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetUsersQueryKey() });
        toast({ title: `Foydalanuvchi ${newStatus === "active" ? "faollashtirildi" : "bloklandi"}` });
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
          {isAdmin && (
            <TabsTrigger value="users" className="flex-1 sm:flex-none">
              <Users className="mr-2 h-4 w-4" /> Foydalanuvchilar
            </TabsTrigger>
          )}
          <TabsTrigger value="telegram" className="flex-1 sm:flex-none">
            <Send className="mr-2 h-4 w-4" /> Telegram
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

        {/* USERS TAB */}
        {isAdmin && (
          <TabsContent value="users" className="pt-4">
            <Card>
              <CardHeader>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div>
                    <CardTitle>Foydalanuvchilar</CardTitle>
                    <CardDescription>Tizim foydalanuvchilarini boshqarish</CardDescription>
                  </div>
                  <Button onClick={openAddUser}>
                    <UserPlus className="mr-2 h-4 w-4" /> Foydalanuvchi qo'shish
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {/* Filters */}
                <div className="flex flex-col sm:flex-row gap-3 mb-4">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="F.I.Sh bo'yicha qidirish..."
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                  <Select value={userRoleFilter} onValueChange={setUserRoleFilter}>
                    <SelectTrigger className="w-[160px]">
                      <SelectValue placeholder="Rol" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Barcha rollar</SelectItem>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="operator">Operator</SelectItem>
                      <SelectItem value="teacher">O'qituvchi</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Users table */}
                <div className="rounded-md border overflow-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>F.I.Sh</TableHead>
                        <TableHead>Login</TableHead>
                        <TableHead>Rol</TableHead>
                        <TableHead>Telefon</TableHead>
                        <TableHead>Holat</TableHead>
                        <TableHead className="text-right">Amallar</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {usersData?.data?.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                            Foydalanuvchilar topilmadi
                          </TableCell>
                        </TableRow>
                      )}
                      {usersData?.data?.map((user: any) => (
                        <TableRow key={user.id}>
                          <TableCell className="font-medium">{user.fullName}</TableCell>
                          <TableCell className="text-muted-foreground">{user.username}</TableCell>
                          <TableCell>
                            <Badge variant={user.role === "admin" ? "default" : user.role === "operator" ? "secondary" : "outline"}>
                              {ROLE_LABELS[user.role] || user.role}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-muted-foreground">{user.phone || "—"}</TableCell>
                          <TableCell>
                            <Badge variant={user.status === "active" ? "default" : "destructive"} className={user.status === "active" ? "bg-green-500" : ""}>
                              {user.status === "active" ? "Faol" : "Faol emas"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost" size="icon"
                                onClick={() => handleToggleStatus(user)}
                                title={user.status === "active" ? "Bloklash" : "Faollashtirish"}
                              >
                                {user.status === "active" ? (
                                  <ToggleRight className="h-4 w-4 text-green-500" />
                                ) : (
                                  <ToggleLeft className="h-4 w-4 text-muted-foreground" />
                                )}
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => openEditUser(user)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="icon" className="text-destructive"
                                onClick={() => setDeletingUser(user)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <p className="text-sm text-muted-foreground mt-2">
                  Jami: {usersData?.total ?? 0} foydalanuvchi
                </p>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* TELEGRAM TAB */}
        <TabsContent value="telegram" className="pt-4">
          <div className="space-y-6 max-w-2xl">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Send className="h-5 w-5" />Telegram Bot Sozlamalari</CardTitle>
                <CardDescription>Telegram bot orqali qarzdorlar va past davomatlarga avtomatik xabar yuborish</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="rounded-lg border bg-muted/50 p-4 space-y-2">
                  <p className="text-sm font-medium">Botni qanday sozlash kerak?</p>
                  <ol className="text-sm text-muted-foreground space-y-1 list-decimal list-inside">
                    <li>Telegramda @BotFather ga boring va /newbot yuboring</li>
                    <li>Botga nom va username bering — BotFather sizga token beradi</li>
                    <li>Tokenni quyidagi maydonga kiriting</li>
                    <li>Botni guruh/kanalingizga qo'shing va chat ID ni kiriting</li>
                    <li>"Ulanishni tekshirish" tugmasini bosing</li>
                  </ol>
                </div>
                <div className="space-y-3">
                  <div>
                    <Label>Bot Token</Label>
                    <Input
                      type="password"
                      placeholder="1234567890:ABCDefGhIJKlmNoPQRsTUVwxyZ"
                      className="mt-1 font-mono"
                    />
                    <p className="text-xs text-muted-foreground mt-1">@BotFather dan olingan token</p>
                  </div>
                  <div>
                    <Label>Chat ID</Label>
                    <Input
                      placeholder="-1001234567890"
                      className="mt-1 font-mono"
                    />
                    <p className="text-xs text-muted-foreground mt-1">Xabar yuboriladigan guruh yoki kanal ID si</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" className="gap-2">
                    <Send className="h-4 w-4" />Ulanishni tekshirish
                  </Button>
                  <Button className="gap-2">
                    <Save className="h-4 w-4" />Saqlash
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Bildirishnoma Shablonlari</CardTitle>
                <CardDescription>Har bir vaziyat uchun xabar matni</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label>Qarz eslatma xabari</Label>
                  <textarea
                    className="mt-1 w-full min-h-[80px] rounded-md border bg-background px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-ring"
                    defaultValue={"Hurmatli {ismi}, sizning {markaz_nomi} ga {qarz} so'm qarzingiz bor. Iltimos to'lovni amalga oshiring."}
                    readOnly
                  />
                  <p className="text-xs text-muted-foreground mt-1">{"Mavjud o'zgaruvchilar: {ismi}, {markaz_nomi}, {qarz}, {kurs}"}</p>
                </div>
                <div>
                  <Label>Past davomat eslatmasi</Label>
                  <textarea
                    className="mt-1 w-full min-h-[80px] rounded-md border bg-background px-3 py-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-ring"
                    defaultValue={"Hurmatli {ismi}, bu oy siz {kelgan_kun} kun darsga keldingiz. Davomatingizga e'tibor bering."}
                    readOnly
                  />
                </div>
                <p className="text-sm text-muted-foreground border rounded-md p-3 bg-muted/30">
                  <strong>Eslatma:</strong> Bu funksiya hozirda ishlab chiqilmoqda. Token va Chat ID saqlangandan so'ng, bildirishnomalar Hisobotlar sahifasidagi "Bildirishnomalar" bo'limidan yuboriladi.
                </p>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* User Dialog */}
      <Dialog open={showUserDialog} onOpenChange={setShowUserDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingUser ? "Foydalanuvchini tahrirlash" : "Yangi foydalanuvchi"}
            </DialogTitle>
            <DialogDescription className="sr-only">Foydalanuvchi ma'lumotlarini kiriting</DialogDescription>
          </DialogHeader>
          <Form {...userForm}>
            <form onSubmit={userForm.handleSubmit(handleUserSubmit)} className="space-y-4">
              <FormField control={userForm.control} name="fullName" render={({ field }) => (
                <FormItem>
                  <FormLabel>F.I.Sh <span className="text-destructive">*</span></FormLabel>
                  <FormControl><Input {...field} placeholder="To'liq ism" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={userForm.control} name="username" render={({ field }) => (
                <FormItem>
                  <FormLabel>Login <span className="text-destructive">*</span></FormLabel>
                  <FormControl>
                    <Input {...field} placeholder="login123" autoComplete="off" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={userForm.control} name="password" render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Parol {!editingUser && <span className="text-destructive">*</span>}
                    {editingUser && <span className="text-muted-foreground text-xs ml-1">(o'zgartirmasangiz bo'sh qoldiring)</span>}
                  </FormLabel>
                  <FormControl>
                    <div className="relative">
                      <Input
                        {...field}
                        type={showPassword ? "text" : "password"}
                        placeholder="Kamida 6 ta belgi"
                        autoComplete="new-password"
                      />
                      <Button type="button" variant="ghost" size="icon"
                        className="absolute right-0 top-0 h-full px-3"
                        onClick={() => setShowPassword(!showPassword)}>
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <div className="grid grid-cols-2 gap-4">
                <FormField control={userForm.control} name="role" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Rol <span className="text-destructive">*</span></FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger><SelectValue placeholder="Rol tanlang" /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="operator">Operator</SelectItem>
                        <SelectItem value="teacher">O'qituvchi</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={userForm.control} name="status" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Holat</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="active">Faol</SelectItem>
                        <SelectItem value="inactive">Faol emas</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              <FormField control={userForm.control} name="phone" render={({ field }) => (
                <FormItem>
                  <FormLabel>Telefon</FormLabel>
                  <FormControl><Input {...field} placeholder="+998901234567" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setShowUserDialog(false)}>Bekor qilish</Button>
                <Button type="submit" disabled={createUser.isPending || updateUser.isPending}>
                  {editingUser ? "Saqlash" : "Qo'shish"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deletingUser} onOpenChange={() => setDeletingUser(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>O'chirishni tasdiqlang</AlertDialogTitle>
            <AlertDialogDescription>
              "{deletingUser?.fullName}" foydalanuvchisini o'chirishni xohlaysizmi? Bu amalni qaytarib bo'lmaydi.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Bekor qilish</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteUser} className="bg-destructive text-destructive-foreground">
              O'chirish
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
