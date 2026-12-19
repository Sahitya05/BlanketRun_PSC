import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, CheckCircle2, ShieldAlert } from 'lucide-react';
import { donationsApi, matchingApi, placesApi, uploadsApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { DonationImageGallery, DonationImageUploader } from '../../components/donations/DonationImages';
import { MatchScoreCard } from '../../components/matching/MatchScoreCard';
import { SeedBadge, StatusBadge } from '../../components/ui/Badges';
import { ConfirmDialog, ErrorBanner, PageLoader } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { formatCategory, formatDateTime } from '../../lib/format';
import type { Donation, ImageRecord, InspectionOutcome, Opportunity, Place } from '../../types/api';

const stockSchema = z.object({
  delta: z.coerce
    .number()
    .int('Delta must be a whole number')
    .refine((v) => v !== 0, 'Adjustment delta cannot be 0')
    .refine((v) => Math.abs(v) <= 100000, 'Delta cannot exceed 100,000'),
  reason: z.string().trim().min(1, 'Reason is required').max(200, 'Max 200 characters'),
});

type StockFormInput = z.input<typeof stockSchema>;
type StockFormValues = z.output<typeof stockSchema>;

export function DonationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();

  const [donation, setDonation] = useState<Donation | null>(null);
  const [centre, setCentre] = useState<Place | null>(null);
  const [images, setImages] = useState<ImageRecord[]>([]);
  const [deletingImageId, setDeletingImageId] = useState<string | null>(null);
  const [matches, setMatches] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pendingStock, setPendingStock] = useState<StockFormValues | null>(null);
  const [pendingInspect, setPendingInspect] = useState<InspectionOutcome | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<StockFormInput, unknown, StockFormValues>({
    resolver: zodResolver(stockSchema),
    defaultValues: { delta: 5, reason: '' },
  });

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [don, matchRes, imgRes] = await Promise.all([
        donationsApi.getDonation(id),
        matchingApi.matchDonation(id, { limit: 10 }),
        uploadsApi.listDonationImages(id).catch(() => ({ items: [] })),
      ]);
      setDonation(don);
      setMatches(matchRes.items);
      setImages(imgRes.items);
      const ctr = await placesApi.getCentre(don.centre_id);
      setCentre(ctr);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const applyStockAdjustment = async (values: StockFormValues) => {
    if (!id) return;
    setSubmitting(true);
    try {
      await donationsApi.adjustStock(id, values);
      toast.success('Stock adjusted', `Available stock updated by ${values.delta > 0 ? `+${values.delta}` : values.delta}.`);
      reset({ delta: 5, reason: '' });
      setPendingStock(null);
      await load();
    } catch (err) {
      toast.error('Stock adjustment failed', normalizeApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  const onStockSubmit = (values: StockFormValues) => {
    if (values.delta < 0) {
      setPendingStock(values);
      return;
    }
    applyStockAdjustment(values);
  };

  const applyInspection = async (outcome: InspectionOutcome) => {
    if (!id) return;
    setSubmitting(true);
    try {
      await donationsApi.inspectDonation(id, outcome);
      toast.success('Inspection recorded', `Donation outcome: ${outcome}.`);
      setPendingInspect(null);
      await load();
    } catch (err) {
      toast.error('Inspection failed', normalizeApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAttachImages = async (keys: string[]) => {
    if (!id || keys.length === 0) return;
    await uploadsApi.attachDonationImages(id, keys);
    toast.success('Photos attached', `${keys.length} verified photo(s) added to donation.`);
    await load();
  };

  const handleDeleteImage = async (imageId: string) => {
    if (!id) return;
    setDeletingImageId(imageId);
    try {
      await uploadsApi.deleteDonationImage(id, imageId);
      toast.info('Photo removed', 'Image deleted from donation.');
      await load();
    } catch (err) {
      toast.error('Delete failed', normalizeApiError(err).message);
    } finally {
      setDeletingImageId(null);
    }
  };

  if (loading) return <PageLoader label="Loading donation details..." />;
  if (error || !donation) {
    return (
      <div className="space-y-4">
        <Link to="/donations" className="inline-flex items-center gap-1.5 text-xs font-semibold text-winter-700 hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Inventory
        </Link>
        <ErrorBanner message={error || 'Donation not found'} onRetry={load} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link to="/donations" className="inline-flex items-center gap-1.5 text-xs font-semibold text-winter-700 hover:underline">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Inventory
      </Link>

      <div className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-winter-900">{formatCategory(donation.category)}</h1>
              <StatusBadge status={donation.condition} />
              <SeedBadge isSeed={donation.is_seed} />
              {donation.size && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  Size: {donation.size}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {centre ? `${centre.name} (${centre.city})` : donation.centre_id} · ID {donation.id}
            </p>
            {donation.description && <p className="mt-2 text-sm text-slate-700">{donation.description}</p>}
          </div>
          <div className="text-right text-xs text-slate-500">
            <p>Created: {formatDateTime(donation.created_at)}</p>
            <p>Updated: {formatDateTime(donation.updated_at)}</p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            { label: 'Total Registered', value: donation.qty_total, cls: 'bg-slate-50 text-winter-900' },
            { label: 'Available', value: donation.qty_available, cls: 'bg-emerald-50 text-emerald-800' },
            { label: 'Reserved', value: donation.qty_reserved, cls: 'bg-warm-50 text-warm-800' },
            { label: 'Delivered', value: donation.qty_delivered, cls: 'bg-winter-50 text-winter-800' },
            { label: 'Discarded', value: donation.qty_discarded, cls: 'bg-red-50 text-red-800' },
          ].map((stat) => (
            <div key={stat.label} className={`rounded-xl p-3.5 ${stat.cls}`}>
              <p className="text-xs font-medium opacity-80">{stat.label}</p>
              <p className="mt-1 text-xl font-bold">{stat.value}</p>
            </div>
          ))}
        </div>
      </div>

      {donation.condition === 'needs_inspection' && (
        <div className="card border-amber-200 bg-amber-50/40 p-6">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-600" />
            <div className="flex-1">
              <h2 className="text-base font-bold text-winter-900">Inspection Required Before Distribution</h2>
              <p className="mt-1 text-xs text-slate-600">
                Approve this batch as New or Good to unlock it for matching, or Reject to discard all available units.
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => applyInspection('new')}
                  className="btn-primary text-xs"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Approve as New
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => applyInspection('good')}
                  className="btn-secondary text-xs"
                >
                  Approve as Good
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setPendingInspect('reject')}
                  className="btn-danger text-xs"
                >
                  Reject &amp; Discard
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="card p-6">
        <h2 className="text-base font-bold text-winter-900">Adjust Available Stock</h2>
        <p className="mt-1 text-xs text-slate-500">
          Add or remove unreserved available units (`POST /donations/{donation.id}/stock`). Reserved or delivered stock is never modified.
        </p>

        <form onSubmit={handleSubmit(onStockSubmit)} className="mt-4 grid gap-3 sm:grid-cols-4" noValidate>
          <div>
            <label htmlFor="delta" className="block text-xs font-medium text-winter-900">
              Delta (+/-)
            </label>
            <input id="delta" type="number" className="input-field mt-1" {...register('delta')} />
            {errors.delta && <p className="mt-1 text-xs text-red-600">{errors.delta.message}</p>}
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="reason" className="block text-xs font-medium text-winter-900">
              Reason
            </label>
            <input
              id="reason"
              type="text"
              placeholder="Physical recount or damaged units removed"
              className="input-field mt-1"
              {...register('reason')}
            />
            {errors.reason && <p className="mt-1 text-xs text-red-600">{errors.reason.message}</p>}
          </div>

          <div className="flex items-end">
            <button type="submit" disabled={submitting} className="btn-primary w-full">
              {submitting ? 'Updating...' : 'Apply Adjustment'}
            </button>
          </div>
        </form>
      </div>

      <div className="card space-y-4 p-6">
        <h2 className="text-base font-bold text-winter-900">Donation Photos</h2>
        <DonationImageGallery
          images={images}
          onDelete={handleDeleteImage}
          deletingId={deletingImageId}
        />
        <DonationImageUploader
          centreId={donation.centre_id}
          existingCount={images.length}
          onUploadedForDonation={handleAttachImages}
        />
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-bold text-winter-900">Matching Shelter Requests</h2>
        {matches.length === 0 ? (
          <div className="card p-6 text-center text-sm text-slate-500">
            {donation.distributable
              ? 'No eligible open shelter requests currently match this donation.'
              : 'This donation must pass inspection before matches can be computed.'}
          </div>
        ) : (
          matches.map((m) => <MatchScoreCard key={`${m.donation_id}-${m.request_id}`} opportunity={m} />)
        )}
      </div>

      <ConfirmDialog
        open={pendingStock !== null}
        title="Confirm Stock Reduction"
        message={`Reduce available stock by ${Math.abs(pendingStock?.delta ?? 0)} unit(s)? Reason: "${pendingStock?.reason ?? ''}"`}
        confirmLabel="Reduce Stock"
        loading={submitting}
        onConfirm={() => pendingStock && applyStockAdjustment(pendingStock)}
        onCancel={() => setPendingStock(null)}
      />

      <ConfirmDialog
        open={pendingInspect === 'reject'}
        title="Reject and Discard Batch?"
        message={`Rejecting inspection will discard all ${donation.qty_available} available unit(s). This cannot be undone.`}
        confirmLabel="Reject & Discard"
        loading={submitting}
        onConfirm={() => applyInspection('reject')}
        onCancel={() => setPendingInspect(null)}
      />
    </div>
  );
}
