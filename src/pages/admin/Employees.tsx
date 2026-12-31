import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2, Shield, UserPlus, Eye, EyeOff, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { toast } from "sonner";

interface RoleOption {
  id: string;
  name: string;
  description: string;
  permissions: string[];
}

interface EmployeeRecord {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  isAdmin: boolean;
  customRoles: Array<{ id: string; name: string }>;
  permissions_count: number;
  created_at: string;
}

interface LookupUser {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
}

const AdminEmployees = () => {
  const { user, hasPermission } = useAuth();
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<"new" | "existing">("new");
  const [fullName, setFullName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [selectedRoleIds, setSelectedRoleIds] = useState<Set<string>>(new Set());

  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupResults, setLookupResults] = useState<LookupUser[]>([]);
  const [selectedExisting, setSelectedExisting] = useState<LookupUser | null>(null);

  const [editing, setEditing] = useState<EmployeeRecord | null>(null);
  const [editName, setEditName] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editRoleIds, setEditRoleIds] = useState<Set<string>>(new Set());

  const [saving, setSaving] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<EmployeeRecord | null>(null);
  const [revoking, setRevoking] = useState(false);

  const canCreate = hasPermission("employees.create");
  const canEdit = hasPermission("employees.edit");
  const canDelete = hasPermission("employees.delete");

  const loadData = async () => {
    setLoading(true);
    try {
      const [empRes, roleRes] = await Promise.all([
        api<EmployeeRecord[]>("/api/admin/employees"),
        api<RoleOption[]>("/api/admin/roles").catch(() => [] as RoleOption[]),
      ]);
      setEmployees(Array.isArray(empRes) ? empRes : []);
      setRoles(Array.isArray(roleRes) ? roleRes : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load employees");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (!createOpen || createMode !== "existing" || lookupQuery.trim().length < 2) {
      setLookupResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api<LookupUser[]>(`/api/admin/employees/lookup?q=${encodeURIComponent(lookupQuery.trim())}`)
        .then((res) => setLookupResults(Array.isArray(res) ? res : []))
        .catch(() => setLookupResults([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [createOpen, createMode, lookupQuery]);

  const openCreate = () => {
    setCreateMode("new");
    setFullName("");
    setIdentifier("");
    setPassword("");
    setShowPassword(false);
    setSelectedRoleIds(new Set());
    setLookupQuery("");
    setLookupResults([]);
    setSelectedExisting(null);
    setCreateOpen(true);
  };

  const openEdit = (emp: EmployeeRecord) => {
    setEditing(emp);
    setEditName(emp.full_name || "");
    setEditPassword("");
    setShowPassword(false);
    setEditRoleIds(new Set(emp.customRoles.map((r) => r.id)));
  };

  const toggleRole = (setFn: React.Dispatch<React.SetStateAction<Set<string>>>, roleId: string, checked: boolean) => {
    setFn((prev) => {
      const next = new Set(prev);
      if (checked) next.add(roleId);
      else next.delete(roleId);
      return next;
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedRoleIds.size === 0) {
      toast.error("Please assign at least one role");
      return;
    }
    setSaving(true);
    try {
      if (createMode === "new") {
        if (password.length < 6) {
          toast.error("Password must be at least 6 characters");
          setSaving(false);
          return;
        }
        await api("/api/admin/employees", {
          method: "POST",
          body: JSON.stringify({
            full_name: fullName.trim(),
            identifier: identifier.trim(),
            password,
            role_ids: Array.from(selectedRoleIds),
          }),
        });
        toast.success("Employee account created");
      } else {
        if (!selectedExisting) {
          toast.error("Select a registered user first");
          setSaving(false);
          return;
        }
        await api(`/api/admin/employees/${selectedExisting.id}`, {
          method: "PUT",
          body: JSON.stringify({
            role_ids: Array.from(selectedRoleIds),
          }),
        });
        toast.success("Role assigned to existing user");
      }
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save employee");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (editPassword && editPassword.length < 6) {
      toast.error("New password must be at least 6 characters");
      return;
    }
    setSaving(true);
    try {
      await api(`/api/admin/employees/${editing.id}`, {
        method: "PUT",
        body: JSON.stringify({
          full_name: editName.trim(),
          role_ids: editing.isAdmin ? undefined : Array.from(editRoleIds),
          password: editPassword || undefined,
        }),
      });
      toast.success("Employee updated");
      setEditing(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update employee");
    } finally {
      setSaving(false);
    }
  };

  const handleRevoke = (emp: EmployeeRecord) => {
    setRevokeTarget(emp);
  };

  const confirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await api(`/api/admin/employees/${revokeTarget.id}`, { method: "DELETE" });
      toast.success("Employee access removed");
      setRevokeTarget(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove employee access");
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl">Employees &amp; Staff</h1>
          <p className="text-sm text-muted-foreground">
            Add employee accounts and assign custom roles to control what each team member can access.
          </p>
        </div>
        {canCreate && (
          <Button onClick={openCreate} className="gap-1.5">
            <UserPlus className="h-4 w-4" />
            Add Employee
          </Button>
        )}
      </div>

      {roles.length === 0 && !loading && (
        <Card className="p-4 border-amber-200 bg-amber-50 text-amber-900 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs sm:text-sm">
            Create at least one custom role before adding employee accounts.
          </p>
          <Button asChild size="sm" variant="outline" className="bg-white">
            <Link to="/admin/roles">Go to Roles &amp; Permissions</Link>
          </Button>
        </Card>
      )}

      <Card className="border-border overflow-x-auto">
        {loading ? (
          <div className="p-10 text-center text-sm text-muted-foreground">Loading employees...</div>
        ) : employees.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">No staff accounts found.</div>
        ) : (
          <table className="w-full text-sm min-w-[680px]">
            <thead className="bg-muted/50 text-xs text-muted-foreground border-b border-border">
              <tr>
                <th className="text-left py-3 px-4">Employee</th>
                <th className="text-left py-3 px-4">Contact</th>
                <th className="text-left py-3 px-4">Assigned Role(s)</th>
                <th className="text-left py-3 px-4">Access</th>
                <th className="text-right py-3 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {employees.map((emp) => {
                const isSelf = emp.id === user?.id;
                const canModifyThis = !emp.isAdmin || Boolean(user?.isAdmin);
                return (
                  <tr key={emp.id} className="hover:bg-muted/20">
                    <td className="py-3 px-4 font-medium text-foreground">
                      <div className="flex items-center gap-2">
                        <span>{emp.full_name || "—"}</span>
                        {isSelf && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                            You
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-muted-foreground">
                      <div className="space-y-0.5 text-xs">
                        {emp.email && <div>{emp.email}</div>}
                        {emp.phone && <div className="tabular-nums">{emp.phone}</div>}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1.5">
                        {emp.isAdmin && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-primary text-primary-foreground">
                            <Shield className="h-3 w-3" />
                            Owner / Admin
                          </span>
                        )}
                        {emp.customRoles.map((r) => (
                          <span
                            key={r.id}
                            className="text-xs font-medium px-2 py-0.5 rounded-md bg-secondary text-primary"
                          >
                            {r.name}
                          </span>
                        ))}
                        {!emp.isAdmin && emp.customRoles.length === 0 && (
                          <span className="text-xs text-muted-foreground">No role</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-muted-foreground tabular-nums">
                      {emp.isAdmin ? "Full access" : `${emp.permissions_count} permission${emp.permissions_count === 1 ? "" : "s"}`}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        {canEdit && canModifyThis && !emp.isAdmin && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => openEdit(emp)}
                            aria-label={`Edit ${emp.full_name || emp.email || emp.phone}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                        {canDelete && !emp.isAdmin && !isSelf && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => handleRevoke(emp)}
                            aria-label={`Remove access for ${emp.full_name || emp.email || emp.phone}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                        {emp.isAdmin && (
                          <span className="text-[11px] text-muted-foreground px-2">Protected</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {/* Add Employee / Assign Role Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add Employee</DialogTitle>
            <DialogDescription>
              Create a new employee login or assign a role to an existing registered user.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1">
              <button
                type="button"
                onClick={() => setCreateMode("new")}
                className={`rounded-lg py-2 text-xs font-medium transition-all ${
                  createMode === "new" ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                New Account
              </button>
              <button
                type="button"
                onClick={() => setCreateMode("existing")}
                className={`rounded-lg py-2 text-xs font-medium transition-all ${
                  createMode === "existing" ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Existing User
              </button>
            </div>

            {createMode === "new" ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="emp-name">Full Name *</Label>
                  <Input
                    id="emp-name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                    placeholder="Employee name"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="emp-identifier">Email or Mobile Number *</Label>
                  <Input
                    id="emp-identifier"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                    placeholder="staff@primecart.com or 017XXXXXXXX"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="emp-password">Initial Password *</Label>
                  <div className="relative">
                    <Input
                      id="emp-password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={6}
                      placeholder="At least 6 characters"
                      autoComplete="new-password"
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="emp-search">Find Registered User</Label>
                <div className="relative">
                  <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    id="emp-search"
                    value={lookupQuery}
                    onChange={(e) => {
                      setLookupQuery(e.target.value);
                      setSelectedExisting(null);
                    }}
                    placeholder="Search by name, email, or phone..."
                    className="pl-9"
                  />
                </div>
                {lookupResults.length > 0 && !selectedExisting && (
                  <div className="border border-border rounded-lg divide-y divide-border max-h-40 overflow-y-auto">
                    {lookupResults.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => setSelectedExisting(u)}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-muted transition-colors"
                      >
                        <div className="font-medium text-foreground">{u.full_name || "Unnamed User"}</div>
                        <div className="text-muted-foreground">{u.email || u.phone}</div>
                      </button>
                    ))}
                  </div>
                )}
                {selectedExisting && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-secondary px-3 py-2 text-xs">
                    <div>
                      <div className="font-semibold text-foreground">{selectedExisting.full_name || "Selected User"}</div>
                      <div className="text-muted-foreground">{selectedExisting.email || selectedExisting.phone}</div>
                    </div>
                    <button
                      type="button"
                      className="text-primary font-medium hover:underline"
                      onClick={() => setSelectedExisting(null)}
                    >
                      Change
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label>Assign Role(s) *</Label>
              {roles.length === 0 ? (
                <p className="text-xs text-muted-foreground">No custom roles created yet.</p>
              ) : (
                <div className="border border-border rounded-xl divide-y divide-border max-h-48 overflow-y-auto">
                  {roles.map((r) => (
                    <label
                      key={r.id}
                      className="flex items-start gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-muted/30"
                    >
                      <Checkbox
                        checked={selectedRoleIds.has(r.id)}
                        onCheckedChange={(checked) =>
                          toggleRole(setSelectedRoleIds, r.id, checked === true)
                        }
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-foreground leading-tight">{r.name}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {r.description || `${r.permissions.length} permission(s)`}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving || roles.length === 0}>
                {saving ? "Saving..." : createMode === "new" ? "Create Employee" : "Assign Role"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Employee Modal */}
      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Employee</DialogTitle>
            <DialogDescription>
              Update details, change assigned roles, or optionally set a new password.
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <form onSubmit={handleUpdate} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="edit-emp-name">Full Name</Label>
                <Input
                  id="edit-emp-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-emp-password">New Password (optional)</Label>
                <div className="relative">
                  <Input
                    id="edit-emp-password"
                    type={showPassword ? "text" : "password"}
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    minLength={6}
                    placeholder="Leave blank to keep current password"
                    autoComplete="new-password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                <Label>Assigned Role(s)</Label>
                <div className="border border-border rounded-xl divide-y divide-border max-h-48 overflow-y-auto">
                  {roles.map((r) => (
                    <label
                      key={r.id}
                      className="flex items-start gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-muted/30"
                    >
                      <Checkbox
                        checked={editRoleIds.has(r.id)}
                        disabled={editing.id === user?.id && !user?.isAdmin}
                        onCheckedChange={(checked) =>
                          toggleRole(setEditRoleIds, r.id, checked === true)
                        }
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-foreground leading-tight">{r.name}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {r.description || `${r.permissions.length} permission(s)`}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
                {editRoleIds.size === 0 && (
                  <p className="text-xs text-amber-700">
                    Saving with no roles will remove this user's admin access.
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Save Changes"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(revokeTarget)} onOpenChange={(open) => !open && setRevokeTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Remove Employee Access</DialogTitle>
            <DialogDescription>
              Remove admin access for{" "}
              <strong>{revokeTarget?.full_name || revokeTarget?.email || revokeTarget?.phone}</strong>?
              They will be signed out immediately.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRevokeTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={revoking} onClick={confirmRevoke}>
              {revoking ? "Removing..." : "Remove Access"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminEmployees;
