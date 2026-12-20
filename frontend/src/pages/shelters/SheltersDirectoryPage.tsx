import { useCallback, useEffect, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Building2,
  Edit3,
  MapPin,
  Phone,
  Plus,
  Search,
  Warehouse,
  X,
} from 'lucide-react';

import { placesApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { SeedBadge } from '../../components/ui/Badges';
import {
  EmptyState,
  ErrorBanner,
  PaginationControls,
  SkeletonRows,
} from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { Place } from '../../types/api';

const placeSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  address: z.string().trim().min(1, 'Address is required').max(200),
  city: z.string().trim().min(1, 'City is required').max(80),
  lat: z.coerce
    .number()
    .min(-90, 'Latitude must be between -90 and 90')
    .max(90),
  lng: z.coerce
    .number()
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180),
  contact_name: z
    .string()
    .trim()
    .min(1, 'Contact name is required')
    .max(80),
  contact_phone: z
    .string()
    .trim()
    .min(1, 'Contact phone is required')
    .max(30),
  capacity: z
    .union([
      z.literal(''),
      z.coerce.number().int().min(1).max(100000),
    ])
    .optional()
    .transform((value) =>
      value === '' || value === undefined ? null : Number(value),
    ),
});

type PlaceFormInput = z.input<typeof placeSchema>;
type PlaceFormValues = z.output<typeof placeSchema>;

function PlaceModal({
  open,
  title,
  initial,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  initial?: Place | null;
  onClose: () => void;
  onSave: (values: PlaceFormValues) => Promise<void>;
}) {
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PlaceFormInput, unknown, PlaceFormValues>({
    resolver: zodResolver(placeSchema) as Resolver<
      PlaceFormInput,
      unknown,
      PlaceFormValues
    >,
    defaultValues: initial
      ? {
          name: initial.name,
          address: initial.address,
          city: initial.city,
          lat: initial.lat,
          lng: initial.lng,
          contact_name: initial.contact_name ?? '',
          contact_phone: initial.contact_phone ?? '',
          capacity: initial.capacity ?? '',
        }
      : {
          name: '',
          address: '',
          city: '',
          lat: 12.97,
          lng: 79.14,
          contact_name: '',
          contact_phone: '',
          capacity: '',
        },
  });

  useEffect(() => {
    if (open) {
      setFormError(null);

      reset(
        initial
          ? {
              name: initial.name,
              address: initial.address,
              city: initial.city,
              lat: initial.lat,
              lng: initial.lng,
              contact_name: initial.contact_name ?? '',
              contact_phone: initial.contact_phone ?? '',
              capacity: initial.capacity ?? '',
            }
          : {
              name: '',
              address: '',
              city: '',
              lat: 12.97,
              lng: 79.14,
              contact_name: '',
              contact_phone: '',
              capacity: '',
            },
      );
    }
  }, [open, initial, reset]);

  if (!open) return null;

  const submit = async (values: PlaceFormValues) => {
    setFormError(null);

    try {
      await onSave(values);
      onClose();
    } catch (err) {
      setFormError(normalizeApiError(err).message);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-winter-950/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-winter-900">{title}</h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {formError && (
          <div className="mt-3">
            <ErrorBanner message={formError} />
          </div>
        )}

        <form
          onSubmit={handleSubmit(submit)}
          className="mt-4 space-y-3.5"
          noValidate
        >
          <div>
            <label
              htmlFor="place-name"
              className="block text-xs font-medium text-winter-900"
            >
              Name
            </label>
            <input
              id="place-name"
              className="input-field mt-1"
              {...register('name')}
            />
            {errors.name && (
              <p className="mt-1 text-xs text-red-600">
                {errors.name.message}
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="place-address"
                className="block text-xs font-medium text-winter-900"
              >
                Address
              </label>
              <input
                id="place-address"
                className="input-field mt-1"
                {...register('address')}
              />
              {errors.address && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.address.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="place-city"
                className="block text-xs font-medium text-winter-900"
              >
                City
              </label>
              <input
                id="place-city"
                className="input-field mt-1"
                {...register('city')}
              />
              {errors.city && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.city.message}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="place-lat"
                className="block text-xs font-medium text-winter-900"
              >
                Latitude
              </label>
              <input
                id="place-lat"
                type="number"
                step="any"
                className="input-field mt-1"
                {...register('lat')}
              />
              {errors.lat && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.lat.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="place-lng"
                className="block text-xs font-medium text-winter-900"
              >
                Longitude
              </label>
              <input
                id="place-lng"
                type="number"
                step="any"
                className="input-field mt-1"
                {...register('lng')}
              />
              {errors.lng && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.lng.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="place-cap"
                className="block text-xs font-medium text-winter-900"
              >
                Capacity (optional)
              </label>
              <input
                id="place-cap"
                type="number"
                min={1}
                className="input-field mt-1"
                {...register('capacity')}
              />
              {errors.capacity && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.capacity.message}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="place-cname"
                className="block text-xs font-medium text-winter-900"
              >
                Contact Name
              </label>
              <input
                id="place-cname"
                className="input-field mt-1"
                {...register('contact_name')}
              />
              {errors.contact_name && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.contact_name.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="place-cphone"
                className="block text-xs font-medium text-winter-900"
              >
                Contact Phone
              </label>
              <input
                id="place-cphone"
                className="input-field mt-1"
                {...register('contact_phone')}
              />
              {errors.contact_phone && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.contact_phone.message}
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary"
            >
              {isSubmitting ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SheltersDirectoryPage() {
  const { user } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState<'shelters' | 'centres'>('shelters');
  const [items, setItems] = useState<Place[]>([]);
  const [search, setSearch] = useState('');
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingShelter, setEditingShelter] = useState<Place | null>(null);

  const currentCursor = cursorStack[cursorStack.length - 1];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res =
        tab === 'shelters'
          ? await placesApi.listShelters({
              limit: 25,
              cursor: currentCursor,
            })
          : await placesApi.listCentres({
              limit: 25,
              cursor: currentCursor,
            });

      setItems(res.items);
      setNextCursor(res.next_cursor);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [tab, currentCursor]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = items.filter((place) => {
    if (!search.trim()) return true;

    const query = search.trim().toLowerCase();

    return (
      place.name.toLowerCase().includes(query) ||
      place.city.toLowerCase().includes(query) ||
      place.address.toLowerCase().includes(query)
    );
  });

  const handleCreate = async (values: PlaceFormValues) => {
    if (tab === 'shelters') {
      await placesApi.createShelter(values);
      toast.success(
        'Shelter created',
        `${values.name} added to the directory.`,
      );
    } else {
      await placesApi.createCentre(values);
      toast.success(
        'Collection centre created',
        `${values.name} added to the directory.`,
      );
    }

    await load();
  };

  const handleUpdateShelter = async (values: PlaceFormValues) => {
    if (!editingShelter) return;

    await placesApi.updateShelter(editingShelter.id, values);

    toast.success(
      'Shelter updated',
      `${values.name} details saved.`,
    );

    setEditingShelter(null);
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-winter-900">
            Shelters &amp; Collection Centres
          </h1>

          <p className="mt-1 text-sm text-slate-600">
            Directory of registered locations. Contact details are only
            visible to admins and each place&apos;s own manager.
          </p>
        </div>

        {user?.role === 'NGO_ADMIN' && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            Add {tab === 'shelters' ? 'Shelter' : 'Centre'}
          </button>
        )}
      </div>

      <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => {
              setTab('shelters');
              setCursorStack([null]);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === 'shelters'
                ? 'bg-winter-600 text-white'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Shelters
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('centres');
              setCursorStack([null]);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === 'centres'
                ? 'bg-winter-600 text-white'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            <Warehouse className="h-3.5 w-3.5" />
            Collection Centres
          </button>
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />

          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Search ${tab}...`}
            className="input-field pl-9"
            aria-label={`Search ${tab}`}
          />
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}

      {loading && <SkeletonRows rows={4} />}

      {!loading && !error && filtered.length === 0 && (
        <EmptyState
          title={`No ${tab} found`}
          description="Try clearing your search filter."
        />
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {filtered.map((place) => {
              const canEditShelter =
                tab === 'shelters' &&
                (user?.role === 'NGO_ADMIN' ||
                  (user?.role === 'SHELTER_MANAGER' &&
                    user.shelter_id === place.id));

              return (
                <div key={place.id} className="card p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-winter-900">
                          {place.name}
                        </h2>

                        <SeedBadge isSeed={place.is_seed} />
                      </div>

                      <p className="mt-1 flex items-center gap-1 text-xs text-slate-600">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-winter-600" />
                        {place.address}, {place.city}
                      </p>

                      <p className="mt-1 text-[11px] font-mono text-slate-400">
                        {place.id} · ({place.lat.toFixed(4)},{' '}
                        {place.lng.toFixed(4)})
                      </p>
                    </div>

                    {canEditShelter && (
                      <button
                        type="button"
                        onClick={() => setEditingShelter(place)}
                        className="btn-secondary py-1 px-2.5 text-xs"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </button>
                    )}
                  </div>

                  {(place.contact_name ||
                    place.contact_phone ||
                    place.capacity) && (
                    <div className="mt-4 flex flex-wrap gap-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
                      {place.contact_name && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 text-slate-400" />
                          {place.contact_name} ({place.contact_phone})
                        </span>
                      )}

                      {place.capacity && (
                        <span className="font-medium text-winter-800">
                          Capacity: {place.capacity}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="card">
            <PaginationControls
              count={filtered.length}
              hasPrev={cursorStack.length > 1}
              hasNext={Boolean(nextCursor)}
              onPrev={() =>
                setCursorStack((stack) =>
                  stack.length > 1 ? stack.slice(0, -1) : stack,
                )
              }
              onNext={() =>
                nextCursor &&
                setCursorStack((stack) => [...stack, nextCursor])
              }
            />
          </div>
        </div>
      )}

      <PlaceModal
        open={createOpen}
        title={
          tab === 'shelters'
            ? 'Create Shelter'
            : 'Create Collection Centre'
        }
        onClose={() => setCreateOpen(false)}
        onSave={handleCreate}
      />

      <PlaceModal
        open={editingShelter !== null}
        title={`Edit ${editingShelter?.name ?? 'Shelter'}`}
        initial={editingShelter}
        onClose={() => setEditingShelter(null)}
        onSave={handleUpdateShelter}
      />
    </div>
  );
}
