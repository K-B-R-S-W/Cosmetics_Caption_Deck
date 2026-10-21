import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { nextDuplicatePresetName, type CaptionPresetDto } from "./presetApi";
import {
  parseProjectStylePreset,
  type ProjectStylePreset,
} from "./presets";

type PresetRow = Readonly<{
  id: string;
  name: string;
  preset_document: unknown;
  created_at: string;
  updated_at: string;
}>;

export type PresetRepositoryResult<T> = Promise<Readonly<{
  data: T | null;
  errorCode?: string;
}>>;

function toDto(row: PresetRow): CaptionPresetDto | null {
  const parsed = parseProjectStylePreset({
    ...(typeof row.preset_document === "object" && row.preset_document !== null
      ? row.preset_document
      : {}),
    name: row.name,
  });
  return parsed.ok
      ? {
        id: row.id,
        preset: parsed.preset,
        notices: parsed.notices,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;
}

function databaseErrorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error &&
    typeof error.code === "string"
    ? error.code
    : undefined;
}

export const captionPresetRepository = {
  async list(ownerId: string): PresetRepositoryResult<readonly CaptionPresetDto[]> {
    const { data, error } = await createAdminClient()
      .from("caption_presets")
      .select("id, name, preset_document, created_at, updated_at")
      .eq("owner_id", ownerId)
      .order("updated_at", { ascending: false });
    if (error) return { data: null, errorCode: databaseErrorCode(error) };
    const presets = (data as PresetRow[]).map(toDto);
    return presets.some((preset) => preset === null)
      ? { data: null, errorCode: "INVALID_STORED_PRESET" }
      : { data: presets as CaptionPresetDto[] };
  },

  async create(
    ownerId: string,
    preset: ProjectStylePreset,
  ): PresetRepositoryResult<CaptionPresetDto> {
    const { data, error } = await createAdminClient()
      .from("caption_presets")
      .insert({
        owner_id: ownerId,
        name: preset.name,
        preset_document: preset,
      })
      .select("id, name, preset_document, created_at, updated_at")
      .single();
    return error
      ? { data: null, errorCode: databaseErrorCode(error) }
      : { data: toDto(data as PresetRow) };
  },

  async rename(
    ownerId: string,
    presetId: string,
    name: string,
  ): PresetRepositoryResult<CaptionPresetDto> {
    const admin = createAdminClient();
    const current = await admin.from("caption_presets")
      .select("id, name, preset_document, created_at, updated_at")
      .eq("id", presetId)
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (current.error) return { data: null, errorCode: databaseErrorCode(current.error) };
    if (!current.data) return { data: null };
    const document = {
      ...(current.data.preset_document as Record<string, unknown>),
      name,
    };
    const { data, error } = await admin.from("caption_presets")
      .update({ name, preset_document: document })
      .eq("id", presetId)
      .eq("owner_id", ownerId)
      .select("id, name, preset_document, created_at, updated_at")
      .maybeSingle();
    return error
      ? { data: null, errorCode: databaseErrorCode(error) }
      : { data: data ? toDto(data as PresetRow) : null };
  },

  async delete(ownerId: string, presetId: string): PresetRepositoryResult<boolean> {
    const { data, error } = await createAdminClient()
      .from("caption_presets")
      .delete()
      .eq("id", presetId)
      .eq("owner_id", ownerId)
      .select("id");
    return error
      ? { data: null, errorCode: databaseErrorCode(error) }
      : { data: data.length === 1 };
  },

  async duplicate(
    ownerId: string,
    presetId: string,
  ): PresetRepositoryResult<CaptionPresetDto> {
    const admin = createAdminClient();
    const source = await admin.from("caption_presets")
      .select("id, name, preset_document, created_at, updated_at")
      .eq("id", presetId)
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (source.error) return { data: null, errorCode: databaseErrorCode(source.error) };
    if (!source.data) return { data: null };
    const names = await admin.from("caption_presets").select("name").eq("owner_id", ownerId);
    if (names.error) return { data: null, errorCode: databaseErrorCode(names.error) };
    const name = nextDuplicatePresetName(
      source.data.name,
      names.data.map((row) => row.name),
    );
    if (!name) return { data: null, errorCode: "CAPTION_PRESET_LIMIT_REACHED" };
    const presetDocument = {
      ...(source.data.preset_document as Record<string, unknown>),
      name,
    };
    const parsed = parseProjectStylePreset(presetDocument);
    if (!parsed.ok) return { data: null, errorCode: "INVALID_STORED_PRESET" };
    const { data, error } = await admin.from("caption_presets")
      .insert({ owner_id: ownerId, name, preset_document: parsed.preset })
      .select("id, name, preset_document, created_at, updated_at")
      .single();
    return error
      ? { data: null, errorCode: databaseErrorCode(error) }
      : { data: toDto(data as PresetRow) };
  },
};

export type CaptionPresetRepository = typeof captionPresetRepository;
