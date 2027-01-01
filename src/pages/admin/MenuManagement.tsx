import { useEffect, useMemo, useState } from "react";
import {
  GripVertical,
  Plus,
  Pencil,
  Trash2,
  RotateCcw,
  Save,
  Search,
  FolderPlus,
  CornerDownRight,
  ArrowUpRight,
  ArrowUp,
  ArrowDown,
  ShieldCheck,
  CheckCircle2,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ADMIN_ICON_OPTIONS,
  AVAILABLE_ADMIN_MENUS,
  DEFAULT_ADMIN_MENU_STRUCTURE,
  cloneMenuTree,
  fetchAdminMenuStructure,
  getAdminIcon,
  saveAdminMenuStructure,
  type AdminMenuNode,
  type CanonicalMenuBlueprint,
} from "@/lib/adminMenu";
import { PERMISSION_MODULES } from "@/lib/permissions";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

type DragPayload =
  | { kind: "catalog"; item: CanonicalMenuBlueprint }
  | { kind: "new-group" }
  | { kind: "root"; rootIndex: number }
  | { kind: "child"; parentIndex: number; childIndex: number };

interface EditorState {
  mode: "create-root" | "create-child" | "edit-root" | "edit-child";
  rootIndex?: number;
  childIndex?: number;
  title: string;
  iconKey: string;
  url: string;
  permission: string;
  isFolder: boolean;
}

const PERMISSION_OPTIONS = [
  { value: "", label: "All Admin Staff (No Extra Restriction)" },
  ...PERMISSION_MODULES.map((m) => ({
    value: `${m.key}.view`,
    label: `${m.label} (${m.key}.view)`,
  })),
];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const AdminMenuManagement = () => {
  const { hasPermission } = useAuth();
  const canEdit = hasPermission("settings.edit");

  const [tree, setTree] = useState<AdminMenuNode[]>(() => cloneMenuTree(DEFAULT_ADMIN_MENU_STRUCTURE));
  const [savedSnapshot, setSavedSnapshot] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState("");
  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null);
  const [dropHint, setDropHint] = useState<string | null>(null);

  const [editor, setEditor] = useState<EditorState | null>(null);

  useEffect(() => {
    fetchAdminMenuStructure()
      .then((loaded) => {
        setTree(loaded);
        setSavedSnapshot(JSON.stringify(loaded));
      })
      .finally(() => setLoading(false));
  }, []);

  const isDirty = useMemo(
    () => Boolean(savedSnapshot) && JSON.stringify(tree) !== savedSnapshot,
    [tree, savedSnapshot]
  );

  // Track which built-in menu IDs or URLs are already placed in the active tree
  const activeUrlSet = useMemo(() => {
    const urls = new Set<string>();
    const ids = new Set<string>();
    for (const root of tree) {
      ids.add(root.id);
      if (root.url) urls.add(root.url);
      for (const child of root.children || []) {
        ids.add(child.id);
        if (child.url) urls.add(child.url);
      }
    }
    return { urls, ids };
  }, [tree]);

  const filteredAvailable = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return AVAILABLE_ADMIN_MENUS;
    return AVAILABLE_ADMIN_MENUS.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.url || "").toLowerCase().includes(q)
    );
  }, [search]);

  const handleSave = async () => {
    if (!canEdit) {
      toast.error("You need settings.edit permission to save menu changes.");
      return;
    }
    setSaving(true);
    try {
      const saved = await saveAdminMenuStructure(tree);
      setTree(saved);
      setSavedSnapshot(JSON.stringify(saved));
      toast.success("Admin navigation updated and saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save menu structure");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    const fresh = cloneMenuTree(DEFAULT_ADMIN_MENU_STRUCTURE);
    setTree(fresh);
    if (!canEdit) return;
    setSaving(true);
    try {
      const saved = await saveAdminMenuStructure(fresh);
      setTree(saved);
      setSavedSnapshot(JSON.stringify(saved));
      toast.success("Menu structure reset to default layout");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to reset menu structure");
    } finally {
      setSaving(false);
    }
  };

  // Remove any existing occurrence of a canonical route/id before moving from Left Panel
  const detachByUrlOrId = (list: AdminMenuNode[], id: string, url?: string): AdminMenuNode[] => {
    const out: AdminMenuNode[] = [];
    for (const root of list) {
      const nextChildren = root.children
        ? root.children.filter((c) => c.id !== id && (!url || c.url !== url))
        : undefined;
      if (root.id === id || (url && root.url === url)) {
        // Promote orphaned children if a parent folder matched by id (rare)
        if (nextChildren && nextChildren.length > 0) {
          out.push(...nextChildren);
        }
        continue;
      }
      out.push({ ...root, children: nextChildren });
    }
    return out;
  };

  const handleDropOnRoot = (targetIndex: number) => {
    if (!dragPayload) return;
    setDropHint(null);

    setTree((prev) => {
      const next = cloneMenuTree(prev);

      if (dragPayload.kind === "new-group") {
        const newNode: AdminMenuNode = {
          id: makeId("group"),
          title: "New Menu Group",
          iconKey: "folder",
          children: [],
        };
        const bounded = Math.max(0, Math.min(targetIndex, next.length));
        next.splice(bounded, 0, newNode);
        return next;
      }

      if (dragPayload.kind === "catalog") {
        const bp = dragPayload.item;
        const alreadyPresent =
          activeUrlSet.ids.has(bp.id) || (bp.url ? activeUrlSet.urls.has(bp.url) : false);
        const cleaned = alreadyPresent ? detachByUrlOrId(next, bp.id, bp.url) : next;
        const node: AdminMenuNode = {
          id: bp.id,
          title: bp.title,
          iconKey: bp.iconKey,
          url: bp.url,
          permission: bp.permission,
        };
        const bounded = Math.max(0, Math.min(targetIndex, cleaned.length));
        cleaned.splice(bounded, 0, node);
        if (alreadyPresent) toast.info(`Moved "${bp.title}" to top level`);
        return cleaned;
      }

      if (dragPayload.kind === "root") {
        const from = dragPayload.rootIndex;
        if (from === targetIndex || from + 1 === targetIndex) return prev;
        const [moved] = next.splice(from, 1);
        const insertAt = from < targetIndex ? targetIndex - 1 : targetIndex;
        next.splice(Math.max(0, Math.min(insertAt, next.length)), 0, moved);
        return next;
      }

      if (dragPayload.kind === "child") {
        const parent = next[dragPayload.parentIndex];
        if (!parent?.children) return prev;
        const [promoted] = parent.children.splice(dragPayload.childIndex, 1);
        if (!promoted) return prev;
        const bounded = Math.max(0, Math.min(targetIndex, next.length));
        next.splice(bounded, 0, promoted);
        toast.success(`Converted "${promoted.title}" into a Main Menu`);
        return next;
      }

      return prev;
    });

    setDragPayload(null);
  };

  const handleDropOnGroup = (parentIndex: number, targetChildIndex?: number) => {
    if (!dragPayload) return;
    setDropHint(null);

    setTree((prev) => {
      const next = cloneMenuTree(prev);
      const targetParent = next[parentIndex];
      if (!targetParent) return prev;

      if (dragPayload.kind === "new-group") {
        toast.error("Nested groups inside submenus are not supported. Drop folders at the main level.");
        return prev;
      }

      if (dragPayload.kind === "catalog") {
        const bp = dragPayload.item;
        const alreadyPresent =
          activeUrlSet.ids.has(bp.id) || (bp.url ? activeUrlSet.urls.has(bp.url) : false);
        const cleaned = alreadyPresent ? detachByUrlOrId(next, bp.id, bp.url) : next;
        const refreshedParentIdx = cleaned.findIndex((n) => n.id === targetParent.id);
        if (refreshedParentIdx < 0) return prev;
        const refreshedParent = cleaned[refreshedParentIdx];
        if (!refreshedParent.children) refreshedParent.children = [];
        const node: AdminMenuNode = {
          id: bp.id,
          title: bp.title,
          iconKey: bp.iconKey,
          url: bp.url,
          permission: bp.permission,
        };
        const idx =
          targetChildIndex !== undefined
            ? Math.max(0, Math.min(targetChildIndex, refreshedParent.children.length))
            : refreshedParent.children.length;
        refreshedParent.children.splice(idx, 0, node);
        if (alreadyPresent) toast.info(`Moved "${bp.title}" under "${refreshedParent.title}"`);
        return cleaned;
      }

      if (dragPayload.kind === "root") {
        const from = dragPayload.rootIndex;
        if (from === parentIndex) return prev;
        const sourceRoot = next[from];
        if (!sourceRoot) return prev;
        if (sourceRoot.children && sourceRoot.children.length > 0) {
          toast.error("Move or remove this group's submenus before converting it into a submenu item.");
          return prev;
        }
        const [moved] = next.splice(from, 1);
        const adjustedParentIdx = from < parentIndex ? parentIndex - 1 : parentIndex;
        const newParent = next[adjustedParentIdx];
        if (!newParent) return prev;
        if (!newParent.children) newParent.children = [];
        const insertIdx =
          targetChildIndex !== undefined
            ? Math.max(0, Math.min(targetChildIndex, newParent.children.length))
            : newParent.children.length;
        newParent.children.splice(insertIdx, 0, {
          id: moved.id,
          title: moved.title,
          iconKey: moved.iconKey,
          url: moved.url,
          permission: moved.permission,
        });
        toast.success(`Moved "${moved.title}" under "${newParent.title}"`);
        return next;
      }

      if (dragPayload.kind === "child") {
        const srcParent = next[dragPayload.parentIndex];
        if (!srcParent?.children) return prev;
        if (dragPayload.parentIndex === parentIndex && targetChildIndex !== undefined) {
          const from = dragPayload.childIndex;
          if (from === targetChildIndex || from + 1 === targetChildIndex) return prev;
          const [moved] = srcParent.children.splice(from, 1);
          const insertIdx = from < targetChildIndex ? targetChildIndex - 1 : targetChildIndex;
          srcParent.children.splice(
            Math.max(0, Math.min(insertIdx, srcParent.children.length)),
            0,
            moved
          );
          return next;
        }
        const [moved] = srcParent.children.splice(dragPayload.childIndex, 1);
        if (!moved) return prev;
        if (!targetParent.children) targetParent.children = [];
        const insertIdx =
          targetChildIndex !== undefined
            ? Math.max(0, Math.min(targetChildIndex, targetParent.children.length))
            : targetParent.children.length;
        targetParent.children.splice(insertIdx, 0, moved);
        if (dragPayload.parentIndex !== parentIndex) {
          toast.success(`Moved "${moved.title}" under "${targetParent.title}"`);
        }
        return next;
      }

      return prev;
    });

    setDragPayload(null);
  };

  const quickAddToRoot = (bp: CanonicalMenuBlueprint) => {
    setTree((prev) => {
      const next = cloneMenuTree(prev);
      const alreadyPresent =
        activeUrlSet.ids.has(bp.id) || (bp.url ? activeUrlSet.urls.has(bp.url) : false);
      const cleaned = alreadyPresent ? detachByUrlOrId(next, bp.id, bp.url) : next;
      cleaned.push({
        id: bp.id,
        title: bp.title,
        iconKey: bp.iconKey,
        url: bp.url,
        permission: bp.permission,
      });
      return cleaned;
    });
    toast.success(`Added "${bp.title}" to navigation`);
  };

  const promoteChildToRoot = (parentIndex: number, childIndex: number) => {
    setTree((prev) => {
      const next = cloneMenuTree(prev);
      const parent = next[parentIndex];
      if (!parent?.children) return prev;
      const [promoted] = parent.children.splice(childIndex, 1);
      if (!promoted) return prev;
      next.splice(parentIndex + 1, 0, promoted);
      return next;
    });
    toast.success("Converted submenu to Main Menu");
  };

  const moveRootByStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= tree.length) return;
    setTree((prev) => {
      const next = cloneMenuTree(prev);
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const moveChildByStep = (parentIndex: number, childIndex: number, delta: -1 | 1) => {
    setTree((prev) => {
      const next = cloneMenuTree(prev);
      const parent = next[parentIndex];
      if (!parent?.children) return prev;
      const target = childIndex + delta;
      if (target < 0 || target >= parent.children.length) return prev;
      const [moved] = parent.children.splice(childIndex, 1);
      parent.children.splice(target, 0, moved);
      return next;
    });
  };

  const deleteRoot = (index: number) => {
    setTree((prev) => prev.filter((_, i) => i !== index));
  };

  const deleteChild = (parentIndex: number, childIndex: number) => {
    setTree((prev) => {
      const next = cloneMenuTree(prev);
      const parent = next[parentIndex];
      if (!parent?.children) return prev;
      parent.children.splice(childIndex, 1);
      return next;
    });
  };

  const openCreateRoot = (isFolder = true) => {
    setEditor({
      mode: "create-root",
      title: "",
      iconKey: isFolder ? "folder" : "link",
      url: "",
      permission: "",
      isFolder,
    });
  };

  const openCreateChild = (rootIndex: number) => {
    setEditor({
      mode: "create-child",
      rootIndex,
      title: "",
      iconKey: "link",
      url: "/admin",
      permission: "",
      isFolder: false,
    });
  };

  const openEditRoot = (rootIndex: number) => {
    const item = tree[rootIndex];
    if (!item) return;
    setEditor({
      mode: "edit-root",
      rootIndex,
      title: item.title,
      iconKey: item.iconKey,
      url: item.url || "",
      permission: item.permission || "",
      isFolder: Boolean(item.children && !item.url),
    });
  };

  const openEditChild = (rootIndex: number, childIndex: number) => {
    const item = tree[rootIndex]?.children?.[childIndex];
    if (!item) return;
    setEditor({
      mode: "edit-child",
      rootIndex,
      childIndex,
      title: item.title,
      iconKey: item.iconKey,
      url: item.url || "",
      permission: item.permission || "",
      isFolder: false,
    });
  };

  const submitEditor = () => {
    if (!editor) return;
    const cleanTitle = editor.title.trim();
    if (!cleanTitle) {
      toast.error("Menu title is required");
      return;
    }
    const cleanUrl = editor.isFolder ? undefined : editor.url.trim() || "/admin";
    const cleanPerm = editor.permission.trim() || undefined;

    setTree((prev) => {
      const next = cloneMenuTree(prev);
      if (editor.mode === "create-root") {
        next.push({
          id: makeId(editor.isFolder ? "group" : "custom"),
          title: cleanTitle,
          iconKey: editor.iconKey || "folder",
          url: cleanUrl,
          permission: cleanPerm,
          children: editor.isFolder ? [] : undefined,
        });
      } else if (editor.mode === "create-child" && editor.rootIndex !== undefined) {
        const parent = next[editor.rootIndex];
        if (parent) {
          if (!parent.children) parent.children = [];
          parent.children.push({
            id: makeId("sub"),
            title: cleanTitle,
            iconKey: editor.iconKey || "link",
            url: cleanUrl || "/admin",
            permission: cleanPerm,
          });
        }
      } else if (editor.mode === "edit-root" && editor.rootIndex !== undefined) {
        const item = next[editor.rootIndex];
        if (item) {
          item.title = cleanTitle;
          item.iconKey = editor.iconKey || "folder";
          item.url = cleanUrl;
          item.permission = cleanPerm;
          if (editor.isFolder && !item.children) item.children = [];
        }
      } else if (
        editor.mode === "edit-child" &&
        editor.rootIndex !== undefined &&
        editor.childIndex !== undefined
      ) {
        const child = next[editor.rootIndex]?.children?.[editor.childIndex];
        if (child) {
          child.title = cleanTitle;
          child.iconKey = editor.iconKey || "link";
          child.url = cleanUrl || "/admin";
          child.permission = cleanPerm;
        }
      }
      return next;
    });

    setEditor(null);
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-muted-foreground">
        Loading Menu Management builder...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl">Menu Management</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Drag and drop available items, create custom main menus or submenus, nest items freely, and reorder your Admin Panel sidebar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDirty && (
            <span className="text-xs font-medium text-warning px-2.5 py-1 rounded-md bg-warning/10 border border-warning/30">
              Unsaved changes
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleReset}
            disabled={saving || !canEdit}
            className="gap-1.5"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleSave}
            disabled={saving || !canEdit}
            className="gap-1.5"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>

      {!canEdit && (
        <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
          You have view access. Saving navigation changes requires <code>settings.edit</code> permission.
        </div>
      )}

      {/* Two-Panel Drag & Drop Interface */}
      <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6 items-start">
        {/* LEFT PANEL — Available Menus */}
        <Card className="p-4 border-border space-y-3 lg:sticky lg:top-20">
          <div>
            <h2 className="font-semibold text-base">Available Menus</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Drag any item into the Menu Structure Builder or click + to add.
            </p>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter available menus..."
              className="pl-8 h-8 text-xs"
            />
          </div>

          {/* Draggable New Empty Folder / Main Menu */}
          <div
            draggable
            onDragStart={() => setDragPayload({ kind: "new-group" })}
            onDragEnd={() => {
              setDragPayload(null);
              setDropHint(null);
            }}
            className="flex items-center justify-between gap-2.5 rounded-xl border border-dashed border-primary/40 bg-secondary/40 p-2.5 cursor-grab active:cursor-grabbing hover:border-primary transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <GripVertical className="h-4 w-4 text-primary/70 shrink-0" />
              <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <FolderPlus className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground truncate">New Main Menu Group</p>
                <p className="text-[11px] text-muted-foreground truncate">Drag to create collapsible folder</p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-primary shrink-0"
              onClick={() => openCreateRoot(true)}
            >
              + Add
            </Button>
          </div>

          <div className="max-h-[540px] overflow-y-auto space-y-1.5 pr-1">
            {filteredAvailable.map((bp) => {
              const Icon = getAdminIcon(bp.iconKey);
              const isPlaced =
                activeUrlSet.ids.has(bp.id) || (bp.url ? activeUrlSet.urls.has(bp.url) : false);
              return (
                <div
                  key={bp.id}
                  draggable
                  onDragStart={() => setDragPayload({ kind: "catalog", item: bp })}
                  onDragEnd={() => {
                    setDragPayload(null);
                    setDropHint(null);
                  }}
                  className="group flex items-center justify-between gap-2 rounded-xl border border-border bg-background p-2 cursor-grab active:cursor-grabbing hover:border-primary/45 hover:bg-muted/30 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <GripVertical className="h-3.5 w-3.5 text-muted-foreground/60 group-hover:text-primary shrink-0" />
                    <div className="h-7 w-7 rounded-md bg-muted flex items-center justify-center text-foreground/80 shrink-0">
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-foreground truncate">
                          {bp.title}
                        </span>
                        {isPlaced && (
                          <CheckCircle2
                            className="h-3 w-3 text-success shrink-0"
                            aria-label="Active in navigation"
                          />
                        )}
                      </div>
                      <p className="text-[10.5px] text-muted-foreground truncate">
                        {bp.description}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => quickAddToRoot(bp)}
                    title={isPlaced ? "Move to main navigation" : "Add to main navigation"}
                    className="h-7 px-2 rounded-md border border-border bg-card hover:border-primary hover:text-primary text-[11px] font-medium shrink-0 transition-colors"
                  >
                    +
                  </button>
                </div>
              );
            })}
          </div>
        </Card>

        {/* RIGHT PANEL — Menu Structure Builder */}
        <Card className="p-5 border-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div>
              <h2 className="font-semibold text-base">Menu Structure Builder</h2>
              <p className="text-xs text-muted-foreground">
                Reorder main menus, nest submenus under any parent, or promote submenus back to top level.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openCreateRoot(true)}
                className="gap-1.5 text-xs"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                New Main Menu
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openCreateRoot(false)}
                className="gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                New Link Item
              </Button>
            </div>
          </div>

          <div className="space-y-2.5">
            {tree.map((root, rootIndex) => {
              const RootIcon = getAdminIcon(root.iconKey);
              const isGroup = Array.isArray(root.children);
              const children = root.children || [];
              const rootBeforeKey = `root-before-${rootIndex}`;
              const groupZoneKey = `group-${rootIndex}`;

              return (
                <div key={`${root.id}-${rootIndex}`} className="space-y-1.5">
                  {/* Top-Level Drop Slot Above Each Main Menu */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropHint(rootBeforeKey);
                    }}
                    onDragLeave={() => {
                      if (dropHint === rootBeforeKey) setDropHint(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDropOnRoot(rootIndex);
                    }}
                    className={`transition-all rounded-lg ${
                      dropHint === rootBeforeKey
                        ? "h-8 border-2 border-dashed border-primary bg-primary/8 flex items-center justify-center text-[11px] font-medium text-primary"
                        : dragPayload
                          ? "h-2.5 bg-transparent hover:bg-primary/10"
                          : "h-0.5"
                    }`}
                  >
                    {dropHint === rootBeforeKey && "Drop here as Main Menu"}
                  </div>

                  {/* Main Menu Card */}
                  <div
                    onDragOver={(e) => {
                      if (isGroup || dragPayload?.kind === "catalog" || dragPayload?.kind === "child") {
                        e.preventDefault();
                      }
                    }}
                    onDrop={(e) => {
                      if (isGroup && dragPayload?.kind !== "root") {
                        e.preventDefault();
                        handleDropOnGroup(rootIndex);
                      }
                    }}
                    className={`rounded-xl border transition-colors ${
                      dropHint === groupZoneKey
                        ? "border-primary bg-secondary/40"
                        : "border-border bg-card"
                    }`}
                  >
                    <div
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setDragPayload({ kind: "root", rootIndex });
                      }}
                      onDragEnd={() => {
                        setDragPayload(null);
                        setDropHint(null);
                      }}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-3 cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <GripVertical className="h-4 w-4 text-muted-foreground shrink-0" />
                        <div className="h-8 w-8 rounded-lg bg-secondary text-primary flex items-center justify-center shrink-0">
                          <RootIcon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm text-foreground truncate">
                              {root.title}
                            </span>
                            {isGroup ? (
                              <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-md bg-muted text-muted-foreground">
                                Main Menu ({children.length})
                              </span>
                            ) : (
                              <span className="text-[11px] font-mono text-muted-foreground truncate">
                                {root.url}
                              </span>
                            )}
                            {root.permission && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-secondary text-primary">
                                {root.permission}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          disabled={rootIndex === 0}
                          onClick={() => moveRootByStep(rootIndex, -1)}
                          title="Move up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          disabled={rootIndex === tree.length - 1}
                          onClick={() => moveRootByStep(rootIndex, 1)}
                          title="Move down"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        {isGroup ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs gap-1"
                            onClick={() => openCreateChild(rootIndex)}
                            title="Add Submenu Item"
                          >
                            <Plus className="h-3 w-3" /> Submenu
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs gap-1 text-muted-foreground"
                            onClick={() =>
                              setTree((prev) => {
                                const next = cloneMenuTree(prev);
                                if (next[rootIndex]) next[rootIndex].children = [];
                                return next;
                              })
                            }
                            title="Allow nesting submenus under this item"
                          >
                            <FolderPlus className="h-3 w-3" /> Group
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          onClick={() => openEditRoot(rootIndex)}
                          title="Edit menu item"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          onClick={() => deleteRoot(rootIndex)}
                          title="Remove from sidebar"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    {/* Submenus List + Drop Zone */}
                    {isGroup && (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDropHint(groupZoneKey);
                        }}
                        onDragLeave={(e) => {
                          e.stopPropagation();
                          if (dropHint === groupZoneKey) setDropHint(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleDropOnGroup(rootIndex);
                        }}
                        className="mx-3 mb-3 pl-4 border-l-2 border-primary/20 space-y-1.5"
                      >
                        {children.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                            Drag any menu or submenu here to place it under <strong>{root.title}</strong>
                          </div>
                        ) : (
                          children.map((sub, childIndex) => {
                            const SubIcon = getAdminIcon(sub.iconKey);
                            const childBeforeKey = `child-before-${rootIndex}-${childIndex}`;
                            return (
                              <div key={`${sub.id}-${childIndex}`} className="space-y-1">
                                <div
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setDropHint(childBeforeKey);
                                  }}
                                  onDragLeave={(e) => {
                                    e.stopPropagation();
                                    if (dropHint === childBeforeKey) setDropHint(null);
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleDropOnGroup(rootIndex, childIndex);
                                  }}
                                  className={`transition-all rounded ${
                                    dropHint === childBeforeKey
                                      ? "h-6 border-2 border-dashed border-primary bg-primary/8"
                                      : dragPayload
                                        ? "h-1.5 bg-transparent hover:bg-primary/10"
                                        : "h-0"
                                  }`}
                                />

                                <div
                                  draggable
                                  onDragStart={(e) => {
                                    e.stopPropagation();
                                    setDragPayload({ kind: "child", parentIndex: rootIndex, childIndex });
                                  }}
                                  onDragEnd={() => {
                                    setDragPayload(null);
                                    setDropHint(null);
                                  }}
                                  className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-background px-2.5 py-2 cursor-grab active:cursor-grabbing hover:border-primary/40"
                                >
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <CornerDownRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                    <GripVertical className="h-3.5 w-3.5 text-muted-foreground/70 shrink-0" />
                                    <SubIcon className="h-3.5 w-3.5 text-primary shrink-0" />
                                    <span className="text-xs font-medium text-foreground truncate">
                                      {sub.title}
                                    </span>
                                    <span className="text-[11px] font-mono text-muted-foreground truncate hidden sm:inline">
                                      {sub.url}
                                    </span>
                                    {sub.permission && (
                                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground hidden md:inline">
                                        {sub.permission}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="h-6 w-6"
                                      disabled={childIndex === 0}
                                      onClick={() => moveChildByStep(rootIndex, childIndex, -1)}
                                      title="Move up"
                                    >
                                      <ArrowUp className="h-3 w-3" />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="h-6 w-6"
                                      disabled={childIndex === children.length - 1}
                                      onClick={() => moveChildByStep(rootIndex, childIndex, 1)}
                                      title="Move down"
                                    >
                                      <ArrowDown className="h-3 w-3" />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="h-6 w-6 text-primary"
                                      onClick={() => promoteChildToRoot(rootIndex, childIndex)}
                                      title="Convert to Main Menu"
                                    >
                                      <ArrowUpRight className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="h-6 w-6"
                                      onClick={() => openEditChild(rootIndex, childIndex)}
                                      title="Edit submenu"
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      className="h-6 w-6 text-destructive hover:text-destructive"
                                      onClick={() => deleteChild(rootIndex, childIndex)}
                                      title="Remove submenu"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Final Root Drop Zone Below Last Main Menu */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDropHint("root-end");
              }}
              onDragLeave={() => {
                if (dropHint === "root-end") setDropHint(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDropOnRoot(tree.length);
              }}
              className={`rounded-xl border-2 border-dashed transition-all p-3 text-center text-xs ${
                dropHint === "root-end"
                  ? "border-primary bg-primary/10 text-primary font-medium"
                  : "border-border/70 text-muted-foreground"
              }`}
            >
              Drop here to add at the bottom of the Main Menu
            </div>
          </div>
        </Card>
      </div>

      {/* Create / Edit Dialog */}
      <Dialog open={Boolean(editor)} onOpenChange={(open) => !open && setEditor(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editor?.mode === "create-root"
                ? editor.isFolder
                  ? "Create Main Menu Group"
                  : "Create Main Menu Item"
                : editor?.mode === "create-child"
                  ? "Add Submenu Item"
                  : "Edit Menu Item"}
            </DialogTitle>
          </DialogHeader>

          {editor && (
            <div className="space-y-4 py-2">
              <div>
                <Label>Menu Label</Label>
                <Input
                  value={editor.title}
                  onChange={(e) => setEditor({ ...editor, title: e.target.value })}
                  placeholder="e.g. Page Optimization"
                />
              </div>

              {(editor.mode === "create-root" || editor.mode === "edit-root") && (
                <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={editor.isFolder}
                    onChange={(e) => setEditor({ ...editor, isFolder: e.target.checked })}
                    className="h-4 w-4 accent-primary rounded"
                  />
                  Collapsible group (contains submenu items)
                </label>
              )}

              {!editor.isFolder && (
                <div className="space-y-2">
                  <Label>Destination Route</Label>
                  <select
                    value={AVAILABLE_ADMIN_MENUS.some((m) => m.url === editor.url) ? editor.url : ""}
                    onChange={(e) => {
                      const chosen = AVAILABLE_ADMIN_MENUS.find((m) => m.url === e.target.value);
                      if (chosen) {
                        setEditor({
                          ...editor,
                          url: chosen.url || "/admin",
                          title: editor.title || chosen.title,
                          iconKey: chosen.iconKey,
                          permission: chosen.permission || "",
                        });
                      }
                    }}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="">Select a built-in page or type custom route below...</option>
                    {AVAILABLE_ADMIN_MENUS.map((m) => (
                      <option key={m.id} value={m.url}>
                        {m.title} ({m.url})
                      </option>
                    ))}
                  </select>
                  <Input
                    value={editor.url}
                    onChange={(e) => setEditor({ ...editor, url: e.target.value })}
                    placeholder="/admin/..."
                    className="font-mono text-xs"
                  />
                </div>
              )}

              <div>
                <Label>Required RBAC Permission</Label>
                <select
                  value={editor.permission}
                  onChange={(e) => setEditor({ ...editor, permission: e.target.value })}
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm mt-1"
                >
                  {PERMISSION_OPTIONS.map((opt) => (
                    <option key={opt.value || "none"} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label>Icon</Label>
                <div className="grid grid-cols-7 sm:grid-cols-9 gap-1.5 mt-1.5 max-h-40 overflow-y-auto p-1 border border-border rounded-lg">
                  {ADMIN_ICON_OPTIONS.map((opt) => {
                    const IconComp = opt.icon;
                    const selected = editor.iconKey === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        title={opt.label}
                        onClick={() => setEditor({ ...editor, iconKey: opt.key })}
                        className={`h-9 rounded-md flex items-center justify-center border transition-colors ${
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-transparent hover:bg-muted text-foreground"
                        }`}
                      >
                        <IconComp className="h-4 w-4" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditor(null)}>
              Cancel
            </Button>
            <Button type="button" onClick={submitEditor}>
              Apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminMenuManagement;
