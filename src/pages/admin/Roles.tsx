import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2, ShieldCheck, Users, CheckSquare } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import {
  PERMISSION_MODULES,
  ROLE_PRESETS,
  type PermissionAction,
  type PermissionModule,
} from "@/lib/permissions";
import { api } from "@/lib/api";
import { toast } from "sonner";

interface CustomRole {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  employee_count: number;
  created_at: string;
  updated_at: string;
}

const ACTION_COLUMNS: Array<{ action: PermissionAction; label: string }> = [
  { action: "view", label: "View / Read" },
  { action: "create", label: "Create" },
  { action: "edit", label: "Edit / Update" },
  { action: "delete", label: "Delete" },
  { action: "manage", label: "Manage / Full" },
];

const AdminRoles = () => {
  const { user, hasPermission } = useAuth();
  const [roles, setRoles] = useState<CustomRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CustomRole | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CustomRole | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canCreate = hasPermission("roles.create");
  const canEdit = hasPermission("roles.edit");
  const canDelete = hasPermission("roles.delete");

  const loadRoles = async () => {
    setLoading(true);
    try {
      const res = await api<CustomRole[]>("/api/admin/roles");
      setRoles(Array.isArray(res) ? res : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load roles");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRoles();
  }, []);

  const canGrant = (perm: string) => Boolean(user?.isAdmin || hasPermission(perm));

  const openCreate = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setSelected(new Set(["dashboard.view"]));
    setDialogOpen(true);
  };

  const openEdit = (role: CustomRole) => {
    setEditing(role);
    setName(role.name);
    setDescription(role.description || "");
    setSelected(new Set(role.permissions));
    setDialogOpen(true);
  };

  const toggleAction = (mod: PermissionModule, action: PermissionAction, checked: boolean) => {
    const key = `${mod.key}.${action}`;
    if (!canGrant(key)) return;

    setSelected((prev) => {
      const next = new Set(prev);
      if (action === "manage") {
        for (const act of mod.actions) {
          const permKey = `${mod.key}.${act}`;
          if (checked && canGrant(permKey)) next.add(permKey);
          else next.delete(permKey);
        }
      } else if (checked) {
        next.add(key);
        // Any write/delete action automatically implies read/view access on the same module
        if (action !== "view" && mod.actions.includes("view") && canGrant(`${mod.key}.view`)) {
          next.add(`${mod.key}.view`);
        }
      } else {
        next.delete(key);
        next.delete(`${mod.key}.manage`);
        // Unchecking View clears dependent actions for clarity
        if (action === "view") {
          for (const act of mod.actions) {
            next.delete(`${mod.key}.${act}`);
          }
        }
      }
      return next;
    });
  };

  const toggleModuleAll = (mod: PermissionModule, selectAll: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const act of mod.actions) {
        const key = `${mod.key}.${act}`;
        if (selectAll && canGrant(key)) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  };

  const applyPreset = (preset: { name: string; description: string; permissions: string[] }) => {
    if (!editing) {
      setName(preset.name);
      setDescription(preset.description);
    }
    setSelected(new Set(preset.permissions.filter((p) => canGrant(p))));
  };

  const grantAll = () => {
    const next = new Set<string>();
    for (const mod of PERMISSION_MODULES) {
      for (const act of mod.actions) {
        const key = `${mod.key}.${act}`;
        if (canGrant(key)) next.add(key);
      }
    }
    setSelected(next);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Role name is required");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        permissions: Array.from(selected),
      };
      if (editing) {
        await api(`/api/admin/roles/${editing.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        toast.success("Role updated. Changes apply immediately to assigned employees.");
      } else {
        await api("/api/admin/roles", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast.success("Custom role created");
      }
      setDialogOpen(false);
      await loadRoles();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save role");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (role: CustomRole) => {
    setDeleteTarget(role);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/admin/roles/${deleteTarget.id}`, { method: "DELETE" });
      toast.success("Role deleted");
      setDeleteTarget(null);
      await loadRoles();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete role");
    } finally {
      setDeleting(false);
    }
  };

  const summarizeModules = (perms: string[]) => {
    const mods = new Set<string>();
    for (const p of perms) {
      const modKey = p.split(".")[0];
      const found = PERMISSION_MODULES.find((m) => m.key === modKey);
      if (found) mods.add(found.label);
    }
    return Array.from(mods);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl">Roles &amp; Permissions</h1>
          <p className="text-sm text-muted-foreground">
            Create custom employee roles and control access to every menu and action.
          </p>
        </div>
        {canCreate && (
          <Button onClick={openCreate} className="gap-1.5">
            <Plus className="h-4 w-4" />
            Create Role
          </Button>
        )}
      </div>

      {loading ? (
        <Card className="p-10 text-center text-sm text-muted-foreground border-border">
          Loading roles...
        </Card>
      ) : roles.length === 0 ? (
        <Card className="p-10 text-center border-border space-y-3">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary mx-auto">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <div className="space-y-1">
            <h2 className="font-semibold text-base">No custom roles yet</h2>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Create roles like Order Manager, Catalog Manager, or Support Agent to give employees access only to the tools they need.
            </p>
          </div>
          {canCreate && (
            <Button onClick={openCreate} className="gap-1.5 mt-2">
              <Plus className="h-4 w-4" />
              Create First Role
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {roles.map((role) => {
            const mods = summarizeModules(role.permissions);
            return (
              <Card key={role.id} className="p-5 border-border flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-base text-foreground truncate">{role.name}</h3>
                      {role.description && (
                        <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{role.description}</p>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground shrink-0 bg-muted px-2 py-1 rounded-md tabular-nums">
                      <Users className="h-3.5 w-3.5" />
                      {role.employee_count}
                    </span>
                  </div>

                  <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <CheckSquare className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span className="tabular-nums">
                      <strong className="text-foreground">{role.permissions.length}</strong> permission{role.permissions.length === 1 ? "" : "s"} across{" "}
                      <strong className="text-foreground">{mods.length}</strong> module{mods.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  {mods.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {mods.slice(0, 5).map((label) => (
                        <span
                          key={label}
                          className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-secondary text-primary"
                        >
                          {label}
                        </span>
                      ))}
                      {mods.length > 5 && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-muted text-muted-foreground">
                          +{mods.length - 5} more
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {(canEdit || canDelete) && (
                  <div className="flex items-center gap-2 pt-3 border-t border-border">
                    {canEdit && (
                      <Button variant="outline" size="sm" className="flex-1 gap-1.5" onClick={() => openEdit(role)}>
                        <Pencil className="h-3.5 w-3.5" />
                        Edit Permissions
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                        onClick={() => handleDelete(role)}
                        aria-label={`Delete ${role.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
            <DialogTitle>{editing ? `Edit Role: ${editing.name}` : "Create Custom Role"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Updates to permissions take effect immediately for every employee assigned to this role."
                : "Enter a role name, optional description, and choose the permissions to grant."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
            <div className="overflow-y-auto px-6 py-5 space-y-5 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="role-name">Role Name *</Label>
                  <Input
                    id="role-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Order Manager"
                    required
                    maxLength={60}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="role-desc">Description</Label>
                  <Textarea
                    id="role-desc"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Short summary of what this role manages"
                    rows={1}
                    maxLength={300}
                    className="min-h-[38px] resize-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground mr-1">Quick presets:</span>
                  {ROLE_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className="text-xs px-2.5 py-1 rounded-md border border-border bg-background hover:bg-secondary hover:text-primary transition-colors font-medium"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={grantAll}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Grant All
                  </button>
                  <span className="text-muted-foreground text-xs">·</span>
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              <div className="border border-border rounded-xl overflow-x-auto">
                <table className="w-full text-sm min-w-[680px]">
                  <thead className="bg-muted/60 text-xs text-muted-foreground border-b border-border">
                    <tr>
                      <th className="text-left py-2.5 px-4 font-semibold">Menu / Module</th>
                      {ACTION_COLUMNS.map((col) => (
                        <th key={col.action} className="text-center py-2.5 px-2 font-semibold whitespace-nowrap">
                          {col.label}
                        </th>
                      ))}
                      <th className="text-center py-2.5 px-3 font-semibold whitespace-nowrap">All</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {PERMISSION_MODULES.map((mod) => {
                      const availableKeys = mod.actions.map((a) => `${mod.key}.${a}`);
                      const allChecked =
                        availableKeys.length > 0 && availableKeys.every((k) => selected.has(k));
                      return (
                        <tr key={mod.key} className="hover:bg-muted/25">
                          <td className="py-3 px-4">
                            <p className="font-medium text-foreground text-sm leading-tight">{mod.label}</p>
                            <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">{mod.description}</p>
                          </td>
                          {ACTION_COLUMNS.map((col) => {
                            const supported = mod.actions.includes(col.action);
                            const key = `${mod.key}.${col.action}`;
                            const allowed = canGrant(key);
                            return (
                              <td key={col.action} className="py-3 px-2 text-center">
                                {supported ? (
                                  <div className="flex justify-center">
                                    <Checkbox
                                      checked={selected.has(key)}
                                      disabled={!allowed}
                                      aria-label={`${mod.label} ${col.label}`}
                                      onCheckedChange={(checked) =>
                                        toggleAction(mod, col.action, checked === true)
                                      }
                                    />
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground/40 text-xs">—</span>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-3 px-3 text-center">
                            <div className="flex justify-center">
                              <Checkbox
                                checked={allChecked}
                                disabled={!availableKeys.some((k) => canGrant(k))}
                                aria-label={`Select all permissions for ${mod.label}`}
                                onCheckedChange={(checked) =>
                                  toggleModuleAll(mod, checked === true)
                                }
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <DialogFooter className="px-6 py-4 border-t border-border bg-card shrink-0 flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground tabular-nums mr-auto">
                {selected.size} permission{selected.size === 1 ? "" : "s"} selected
              </span>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editing ? "Save Changes" : "Create Role"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Role</DialogTitle>
            <DialogDescription>
              {deleteTarget?.employee_count
                ? `Delete "${deleteTarget.name}"? ${deleteTarget.employee_count} assigned employee(s) will immediately lose permissions from this role.`
                : `Are you sure you want to delete "${deleteTarget?.name}"?`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={deleting} onClick={confirmDelete}>
              {deleting ? "Deleting..." : "Delete Role"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminRoles;
