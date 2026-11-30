import { useState } from "react";
import { useLocation } from "wouter";
import { useLogin, useGetSettings } from "@workspace/api-client-react";
import { GraduationCap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";

export default function Login() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const { data: settings } = useGetSettings();

  const appName = settings?.appName || "Kompyuter Markazi";
  const orgName = settings?.organizationName || "Kompyuter O'quv Markazi";
  const logoUrl = settings?.logoUrl || "";
  const bannerUrl = settings?.bannerUrl || "";

  const loginMutation = useLogin({
    mutation: {
      onSuccess: (data) => {
        localStorage.setItem("token", data.token);
        setLocation("/dashboard");
      },
      onError: () => {
        toast({
          title: "Xatolik",
          description: "Login yoki parol noto'g'ri",
          variant: "destructive",
        });
      },
    },
  });

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const uname = (formData.get("username") as string || username).trim();
    const pwd = (formData.get("password") as string || password).trim();
    if (!uname || !pwd) {
      toast({
        title: "Xatolik",
        description: "Login va parolni kiriting",
        variant: "destructive",
      });
      return;
    }
    loginMutation.mutate({ data: { username: uname, password: pwd } });
  };

  return (
    <div className="min-h-screen w-full grid lg:grid-cols-2">
      <div className="flex items-center justify-center p-8">
        <Card className="w-full max-w-sm">
          <CardHeader className="space-y-1">
            <div className="flex items-center gap-2 mb-4">
              {logoUrl ? (
                <img src={logoUrl} alt="Logo" className="h-8 w-auto object-contain" />
              ) : (
                <GraduationCap className="h-6 w-6 text-primary" />
              )}
              <span className="text-xl font-bold text-primary">{appName}</span>
            </div>
            <CardTitle className="text-2xl">Tizimga kirish</CardTitle>
            <CardDescription>
              CRM tizimidan foydalanish uchun login va parolni kiriting
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-2">
                <Label htmlFor="username">Login</Label>
                <Input
                  id="username"
                  name="username"
                  autoComplete="username"
                  placeholder="admin"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Parol</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                className="w-full"
                disabled={loginMutation.isPending}
              >
                {loginMutation.isPending ? "Kirilmoqda..." : "Kirish"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
      <div className="hidden lg:flex items-center justify-center relative overflow-hidden bg-muted">
        {bannerUrl ? (
          <img src={bannerUrl} alt="Banner" className="absolute inset-0 w-full h-full object-cover" />
        ) : (
          <div className="absolute inset-0 bg-primary/10" />
        )}
        <div className="relative z-10 p-12 text-center max-w-2xl">
          {logoUrl && (
            <img src={logoUrl} alt="Logo" className="h-16 w-auto object-contain mx-auto mb-6 drop-shadow-lg" />
          )}
          <h2 className="text-4xl font-bold text-primary mb-4 drop-shadow">{orgName}</h2>
          <p className="text-lg text-muted-foreground drop-shadow">
            Barcha o'quv jarayonlarini bitta tizimda boshqaring. O'quvchilar, kurslar, to'lovlar va hisobotlar - barchasi nazorat ostida.
          </p>
        </div>
      </div>
    </div>
  );
}
