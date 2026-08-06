import { api, putWithPatchFallback } from "@/lib/api/client";
import { refreshResourceIfOnline, loadCachedProductos } from "@/offline/sync";
import { saveResourceSnapshot } from "@/offline/sqliteStore";

export type AdminProduct = {
  id: number;
  catGeneral: string;
  catGeneralEn?: string | null;
  categoria1: string;
  categoria1En?: string | null;
  fabricanteMarca: string;
  fabricanteMarcaEn?: string | null;
  nombre: string;
  nombreEn?: string | null;

  certifica?: string | null;
  certificaEn?: string | null;
  sello?: string | null;
  selloEn?: string | null;

  atributo1?: string | null;
  atributo1En?: string | null;
  atributo2?: string | null;
  atributo2En?: string | null;
  atributo3?: string | null;
  atributo3En?: string | null;

  tienda?: string | null;
  tiendaEn?: string | null;

  fotoProducto?: string | null;
  fotoSello1?: string | null;
  fotoSello2?: string | null;
  creadoEn?: string | null;
  actualizadoEn?: string | null;
};

export type ProductSealOption = {
  id?: string | number;
  nombreEs?: string | null;
  nombreEn?: string | null;
  valueEs?: string | null;
  valueEn?: string | null;
  imageUrl?: string | null;
  activo?: boolean;
  eliminado?: boolean;
  usageCount?: number;
  creadoEn?: string | null;
  actualizadoEn?: string | null;
};

export type ProductSealSyncResult = {
  ok: boolean;
  imported: number;
  merged?: number;
  total: number;
  alreadyMigrated?: boolean;
  productsUpdated?: number;
  primaryCanonicalized?: number;
  orphanPrimaryCleared?: number;
  secondaryCanonicalized?: number;
  orphanSecondaryCleared?: number;
};

function normalizeSealKey(value?: string | null) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function normalizeImageKey(value?: string | null) {
  return String(value ?? "").trim().toLowerCase();
}

function canonicalSealNameEs(seal: ProductSealOption) {
  return String(seal.nombreEs ?? seal.valueEs ?? seal.nombreEn ?? seal.valueEn ?? "").trim();
}

function canonicalSealNameEn(seal: ProductSealOption) {
  return String(seal.nombreEn ?? seal.valueEn ?? seal.nombreEs ?? seal.valueEs ?? "").trim();
}

function canonicalSealImage(seal: ProductSealOption) {
  return String(seal.imageUrl ?? "").trim();
}

/**
 * Evita que un snapshot antiguo de productos vuelva a introducir sellos que ya
 * no existen en el catálogo administrativo. La tabla de sellos es la autoridad;
 * los campos duplicados del producto se conservan únicamente como representación.
 */
function canonicalizeProductsWithSeals(
  products: AdminProduct[],
  seals: ProductSealOption[]
): AdminProduct[] {
  const activeSeals = seals.filter((seal) => seal.activo !== false && seal.eliminado !== true);
  if (!activeSeals.length) return products;

  const byName = new Map<string, ProductSealOption>();
  const byImage = new Map<string, ProductSealOption>();

  for (const seal of activeSeals) {
    for (const value of [seal.nombreEs, seal.valueEs, seal.nombreEn, seal.valueEn]) {
      const key = normalizeSealKey(value);
      if (key && !byName.has(key)) byName.set(key, seal);
    }

    const imageKey = normalizeImageKey(seal.imageUrl);
    if (imageKey && !byImage.has(imageKey)) byImage.set(imageKey, seal);
  }

  return products.map((product) => {
    const primary =
      byImage.get(normalizeImageKey(product.fotoSello1)) ??
      byName.get(normalizeSealKey(product.sello)) ??
      byName.get(normalizeSealKey(product.selloEn)) ??
      null;

    const hadPrimary = Boolean(
      String(product.sello ?? "").trim() ||
        String(product.selloEn ?? "").trim() ||
        String(product.fotoSello1 ?? "").trim()
    );

    const canonicalPrimaryImage = primary ? canonicalSealImage(primary) || null : null;
    const secondary = byImage.get(normalizeImageKey(product.fotoSello2)) ?? null;
    const canonicalSecondaryImage = secondary ? canonicalSealImage(secondary) || null : null;

    return {
      ...product,
      ...(primary
        ? {
            sello: canonicalSealNameEs(primary) || null,
            selloEn: canonicalSealNameEn(primary) || canonicalSealNameEs(primary) || null,
            fotoSello1: canonicalPrimaryImage,
          }
        : hadPrimary
          ? { sello: null, selloEn: null, fotoSello1: null }
          : {}),
      fotoSello2:
        canonicalSecondaryImage &&
        normalizeImageKey(canonicalSecondaryImage) !== normalizeImageKey(canonicalPrimaryImage)
          ? canonicalSecondaryImage
          : null,
    };
  });
}

async function refreshPublicCacheAfterAdminWrite() {
  try {
    await refreshResourceIfOnline("productos", () => {});
  } catch {
    // No bloquea el guardado del admin si el refresco offline falla.
  }
}

export async function listAdminProductSeals(options: { includeInactive?: boolean } = {}) {
  const { data } = await api.get<ProductSealOption[]>("/admin/productos/sellos", {
    params: options.includeInactive ? { includeInactive: "true" } : undefined,
  });
  return data;
}

export async function createAdminProductSeal(payload: {
  nombreEs?: string | null;
  nombreEn?: string | null;
  imageUrl?: string | null;
  activo?: boolean;
}) {
  const { data } = await api.post<ProductSealOption>("/admin/productos/sellos", payload);
  return data;
}

export async function updateAdminProductSeal(
  id: string | number,
  payload: { nombreEs?: string | null; nombreEn?: string | null; imageUrl?: string | null; activo?: boolean }
) {
  return putWithPatchFallback<ProductSealOption>(`/admin/productos/sellos/${id}`, payload);
}

export async function deleteAdminProductSeal(id: string | number) {
  const { data } = await api.delete(`/admin/productos/sellos/${id}`);
  await refreshPublicCacheAfterAdminWrite();
  return data;
}

export async function syncExistingProductSeals() {
  const { data } = await api.post<ProductSealSyncResult>("/admin/productos/sellos/sync-existing");
  return data;
}

export async function listAdminProducts() {
  const cached = await loadCachedProductos<AdminProduct>().catch(() => []);
  const sealsRequest = listAdminProductSeals().catch(() => [] as ProductSealOption[]);

  const remote = Promise.all([api.get<AdminProduct[]>("/admin/productos"), sealsRequest]).then(
    async ([{ data }, seals]) => {
      const canonicalProducts = canonicalizeProductsWithSeals(data, seals);
      await saveResourceSnapshot("productos", canonicalProducts as any, {
        lastUpdatedAt: new Date().toISOString(),
      }).catch(() => {});
      return canonicalProducts;
    }
  );

  if (cached.length) {
    remote.catch(() => {});
    const canonicalCached = sealsRequest.then((seals) =>
      canonicalizeProductsWithSeals(cached, seals)
    );

    return await Promise.race([
      remote,
      new Promise<AdminProduct[]>((resolve) => {
        setTimeout(() => {
          void canonicalCached.then(resolve);
        }, 350);
      }),
    ]);
  }

  return remote;
}

export async function createAdminProduct(payload: Omit<AdminProduct, "id">) {
  const { data } = await api.post<AdminProduct>("/admin/productos", payload);
  await refreshPublicCacheAfterAdminWrite();
  return data;
}

export async function updateAdminProduct(id: number, payload: Partial<Omit<AdminProduct, "id">>) {
  const data = await putWithPatchFallback<AdminProduct>(`/admin/productos/${id}`, payload);
  await refreshPublicCacheAfterAdminWrite();
  return data;
}

export async function deleteAdminProduct(id: number) {
  const { data } = await api.delete(`/admin/productos/${id}`);
  await refreshPublicCacheAfterAdminWrite();
  return data;
}

export type ImportExcelInput =
  | { uri: string; name: string; mimeType?: string }
  | { file: File };

export async function importProductsExcel(input: ImportExcelInput) {
  const form = new FormData();

  // ✅ WEB: recibimos File directamente
  if ("file" in input) {
    form.append("file", input.file);
  } else {
    // ✅ RN (Android/iOS): FormData file object con uri
    form.append("file", {
      uri: input.uri,
      name: input.name,
      type:
        input.mimeType ??
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    } as any);
  }

  // ⚠️ En React Native, setear manualmente "Content-Type" puede romper el boundary.
  // Dejamos que axios lo resuelva.
  const { data } = await api.post("/admin/productos/import-excel", form);
  await refreshPublicCacheAfterAdminWrite();

  return data;
}
