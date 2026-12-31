import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { api, setAuthToken } from "@/lib/api";
import { permissionGranted, anyPermissionGranted } from "@/lib/permissions";

export interface CustomRoleSummary {
  id: string;
  name: string;
}

export interface AuthUser {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  email_verified?: boolean;
  phone_verified?: boolean;
  roles: string[];
  customRoles?: CustomRoleSummary[];
  permissions?: string[];
  isAdmin: boolean;
  hasAdminAccess?: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  hasPermission: (permission: string) => boolean;
  hasAnyPermission: (...permissions: string[]) => boolean;
  canAccessAdmin: boolean;
  completeAuth: (token: string, user: AuthUser) => void;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null }>;
  signIn: (identifier: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const res = await api<{ user: AuthUser | null }>("/api/auth/me");
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const completeAuth = (token: string, nextUser: AuthUser) => {
    setAuthToken(token);
    setUser(nextUser);
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    try {
      const res = await api<{ token: string; user: AuthUser }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ email, password, full_name: fullName }),
      });
      completeAuth(res.token, res.user);
      return { error: null };
    } catch (err) {
      return { error: err instanceof Error ? err : new Error("Registration failed") };
    }
  };

  const signIn = async (identifier: string, password: string) => {
    try {
      const res = await api<{ token: string; user: AuthUser }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password }),
      });
      completeAuth(res.token, res.user);
      return { error: null };
    } catch (err) {
      return { error: err instanceof Error ? err : new Error("Sign in failed") };
    }
  };

  const signOut = async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    } finally {
      setAuthToken(null);
      setUser(null);
    }
  };

  const hasPermission = useCallback(
    (permission: string) => permissionGranted(user?.permissions, user?.isAdmin, permission),
    [user]
  );

  const hasAnyPermission = useCallback(
    (...permissions: string[]) => anyPermissionGranted(user?.permissions, user?.isAdmin, permissions),
    [user]
  );

  const canAccessAdmin = Boolean(
    user?.isAdmin || user?.hasAdminAccess || (user?.permissions && user.permissions.length > 0)
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        hasPermission,
        hasAnyPermission,
        canAccessAdmin,
        completeAuth,
        signUp,
        signIn,
        signOut,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};
