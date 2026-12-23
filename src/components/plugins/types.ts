export type PluginStatus = "ACTIVE" | "PAUSED" | "NEEDS_REVIEW";

export type PluginCard = {
  key: string; name: string; summary: string; category: string; publisher: string; version: string;
  private: boolean; status: PluginStatus | null; requiredPlan: string | null; failing: number; unlinked: boolean;
};

export type Field = {
  key: string; label: string; type: "text" | "secret" | "url" | "select" | "boolean" | "textarea" | "number"; scope: "config" | "credentials";
  required?: boolean; help?: string; placeholder?: string; options?: { value: string; label: string }[]; default?: string | boolean | number;
};

export type ManifestView = {
  name: string; summary: string; description: string; publisher: string; category: string; version: string; digest: string; private: boolean; provider: string;
  permissions: { permission: string; label: string; reason: string; isNew: boolean }[];
  hosts: { host: string; isNew: boolean }[];
  hostNote: string | null;
  dataSent: string[];
  events: { type: string; fields: string[]; isNew: boolean }[];
  actions: { event: string; method: string; url: string }[];
  settings: Field[];
};

export type Connection = {
  id: string; provider: string; name: string; enabled: boolean; config: Record<string, any>; events: string[]; credentialsSet: Record<string, string>;
  lastSyncAt: string | null; createdAt: string; webhookUrl: string | null; scimBaseUrl: string | null; stats: Record<string, number>; lastError: string | null;
};

export type PluginDetail = ManifestView & {
  key: string; requiredPlan: string | null; defaultEvents: string[];
  abilities: { signIn: boolean; sync: boolean; sends: boolean; several: boolean };
  install: { status: PluginStatus; version: string; digest: string; agreedBy: string | null; createdAt: string; updatedAt: string } | null;
  connections: Connection[];
};

export type Delivery = { id: string; status: string; attempts: number; nextRunAt: string; lastError: string | null; createdAt: string; event: { type: string } };

export type ScopeView = { scope: string; label: string; detail: string; writes: boolean };
