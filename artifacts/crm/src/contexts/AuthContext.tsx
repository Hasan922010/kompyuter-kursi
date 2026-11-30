import { createContext, useContext, ReactNode } from "react";
import { useGetMe } from "@workspace/api-client-react";

export interface UserPermission {
  id: number;
  role: string;
  module: string;
  canView: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  canPrint: boolean;
  canExport: boolean;
}

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  role: string;
  phone?: string | null;
  status: string;
  teacherId?: number | null;
  permissions: UserPermission[];
}

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  can: (module: string, action: "view" | "create" | "update" | "delete" | "print" | "export") => boolean;
  isAdmin: boolean;
  isOperator: boolean;
  isTeacher: boolean;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  isLoading: false,
  can: () => false,
  isAdmin: false,
  isOperator: false,
  isTeacher: false,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const token = localStorage.getItem("token");
  const { data: rawUser, isLoading } = useGetMe({
    query: {
      enabled: !!token,
      retry: false,
    } as any,
  });

  const user: AuthUser | null = rawUser ? {
    id: rawUser.id,
    username: rawUser.username,
    fullName: rawUser.fullName,
    role: rawUser.role,
    phone: rawUser.phone ?? null,
    status: rawUser.status,
    teacherId: rawUser.teacherId ?? null,
    permissions: (rawUser.permissions as UserPermission[]) || [],
  } : null;

  const can = (module: string, action: "view" | "create" | "update" | "delete" | "print" | "export"): boolean => {
    if (!user) return false;
    if (user.role === "admin") return true;
    const perm = user.permissions.find((p) => p.module === module);
    if (!perm) return false;
    switch (action) {
      case "view": return perm.canView;
      case "create": return perm.canCreate;
      case "update": return perm.canUpdate;
      case "delete": return perm.canDelete;
      case "print": return perm.canPrint;
      case "export": return perm.canExport;
    }
  };

  return (
    <AuthContext.Provider value={{
      user,
      isLoading,
      can,
      isAdmin: user?.role === "admin",
      isOperator: user?.role === "operator",
      isTeacher: user?.role === "teacher",
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
