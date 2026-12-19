import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  MapPin,
  PackageCheck,
  Phone,
  Truck,
} from 'lucide-react';
import { deliveriesApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { SeedBadge, StatusBadge } from '../../components/ui/Badges';
import { ErrorBanner, PageLoader } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatCategory, formatDateTime } from '../../lib/format';
import type { DeliveryDetail } from '../../types/api';

const STAGES = [
  { key: 'reserved', label: 'Reserved' },
  { key: 'pickup_confirmed', label: 'Pickup Confirmed' },
  { key: 'in_transit', label: 'In Transit' },
  { key: 'delivered', label: 'Delivered' },
];

export function DeliveryDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const toast = useToast();

  const [delivery, setDelivery] = useState<DeliveryDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingStage, setUpdatingStage] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await deliveriesApi.getDelivery(id);
      setDelivery(detail);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const receiptSchema = z.object({
    received_qty: z.coerce
      .number()
      .int('Must be a whole number')
      .min(0, 'Cannot be negative')
      .max(delivery?.qty ?? 100000, `Cannot exceed delivered quantity (${delivery?.qty ?? 0})`),
    note: z.string().trim().max(500, 'Note must be at most 500 characters').optional(),
  });

  type ReceiptFormInput = z.input<typeof receiptSchema>;
  type ReceiptFormValues = z.output<typeof receiptSchema>;

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting: submittingReceipt },
  } = useForm<ReceiptFormInput, unknown, ReceiptFormValues>({
    resolver: zodResolver(receiptSchema),
    defaultValues: { received_qty: 0, note: '' },
  });

  useEffect(() => {
    if (delivery) {
      reset({ received_qty: delivery.qty, note: '' });
    }
  }, [delivery, reset]);

  const advanceStage = async (stage: 'pickup' | 'transit' | 'deliver') => {
    if (!id || updatingStage) return;
    setUpdatingStage(true);
    try {
      if (stage === 'pickup') {
        await deliveriesApi.confirmPickup(id);
        toast.success('Pickup confirmed', 'Reservation is now collected.');
      } else if (stage === 'transit') {
        await deliveriesApi.startTransit(id);
        toast.success('In transit', 'Delivery marked as in transit.');
      } else {
        await deliveriesApi.confirmDelivery(id);
        toast.success('Delivered!', 'Shelter manager can now confirm receipt.');
      }
      await load();
    } catch (err) {
      toast.error('Stage update failed', normalizeApiError(err).message);
    } finally {
      setUpdatingStage(false);
    }
  };

  const onConfirmReceipt = async (values: ReceiptFormValues) => {
    if (!id) return;
    try {
      const updated = await deliveriesApi.confirmReceipt(id, {
        received_qty: values.received_qty,
        note: values.note || undefined,
      });
      toast.success(
        updated.receipt_status === 'discrepancy' ? 'Receipt recorded with discrepancy' : 'Receipt confirmed',
        `Recorded ${updated.received_qty} received unit(s).`,
      );
      await load();
    } catch (err) {
      toast.error('Receipt confirmation failed', normalizeApiError(err).message);
    }
  };

  if (loading) return <PageLoader label="Loading delivery tracking..." />;
  if (error || !delivery) {
    return (
      <div className="space-y-4">
        <Link to="/deliveries" className="inline-flex items-center gap-1.5 text-xs font-semibold text-winter-700 hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Deliveries
        </Link>
        <ErrorBanner message={error || 'Delivery not found'} onRetry={load} />
      </div>
    );
  }

  const canVolunteerAdvance =
    user?.role === 'NGO_ADMIN' || (user?.role === 'VOLUNTEER' && user.id === delivery.volunteer_id);
  const canShelterReceipt =
    user?.role === 'NGO_ADMIN' || (user?.role === 'SHELTER_MANAGER' && user.shelter_id === delivery.shelter_id);

  const stageIndex = STAGES.findIndex((s) => s.key === delivery.status);
  const watchedReceived = Number(watch('received_qty') ?? delivery.qty);

  return (
    <div className="space-y-6">
      <Link to="/deliveries" className="inline-flex items-center gap-1.5 text-xs font-semibold text-winter-700 hover:underline">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Deliveries
      </Link>

      <div className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-winter-900">
                {delivery.qty} {formatCategory(delivery.category)}
              </h1>
              <StatusBadge status={delivery.status} />
              <StatusBadge status={delivery.receipt_status} />
              <SeedBadge isSeed={delivery.is_seed} />
            </div>
            <p className="mt-1 text-xs font-mono text-slate-500">
              Delivery {delivery.id} · Reservation {delivery.reservation_id} · Distance {delivery.distance_km.toFixed(1)} km
            </p>
          </div>

          {canVolunteerAdvance && (
            <div className="flex flex-wrap gap-2">
              {delivery.status === 'reserved' && (
                <button
                  type="button"
                  disabled={updatingStage}
                  onClick={() => advanceStage('pickup')}
                  className="btn-primary"
                >
                  <PackageCheck className="h-4 w-4" />
                  {updatingStage ? 'Updating...' : 'Confirm Pickup'}
                </button>
              )}
              {delivery.status === 'pickup_confirmed' && (
                <button
                  type="button"
                  disabled={updatingStage}
                  onClick={() => advanceStage('transit')}
                  className="btn-primary"
                >
                  <Truck className="h-4 w-4" />
                  {updatingStage ? 'Updating...' : 'Start Transit'}
                </button>
              )}
              {delivery.status === 'in_transit' && (
                <button
                  type="button"
                  disabled={updatingStage}
                  onClick={() => advanceStage('deliver')}
                  className="btn-accent"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {updatingStage ? 'Updating...' : 'Mark Delivered'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Lifecycle Stepper */}
        {stageIndex >= 0 ? (
          <div className="mt-6 grid gap-3 sm:grid-cols-4">
            {STAGES.map((stage, idx) => {
              const reached = idx <= stageIndex;
              return (
                <div
                  key={stage.key}
                  className={`rounded-xl border p-3.5 ${
                    reached ? 'border-winter-300 bg-winter-50/70' : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                        reached ? 'bg-winter-600 text-white' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className={`text-xs font-bold ${reached ? 'text-winter-900' : 'text-slate-500'}`}>
                      {stage.label}
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500">
                    {stage.key === 'reserved' && formatDateTime(delivery.created_at)}
                    {stage.key === 'pickup_confirmed' && formatDateTime(delivery.pickup_confirmed_at)}
                    {stage.key === 'in_transit' && formatDateTime(delivery.in_transit_at)}
                    {stage.key === 'delivered' && formatDateTime(delivery.delivered_at)}
                  </p>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            This delivery ended with status <strong>{delivery.status}</strong> on {formatDateTime(delivery.updated_at)}.
          </div>
        )}
      </div>

      {/* Handover Contacts */}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Pickup Collection Centre</p>
          {delivery.centre ? (
            <div className="mt-2 space-y-1.5">
              <h2 className="text-base font-bold text-winter-900">{delivery.centre.name}</h2>
              <p className="flex items-center gap-1.5 text-xs text-slate-600">
                <MapPin className="h-3.5 w-3.5 text-winter-600" />
                {delivery.centre.address}, {delivery.centre.city}
              </p>
              {delivery.centre.contact_name && (
                <p className="flex items-center gap-1.5 text-xs font-medium text-winter-800">
                  <Phone className="h-3.5 w-3.5 text-warm-500" />
                  {delivery.centre.contact_name} · {delivery.centre.contact_phone}
                </p>
              )}
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">{delivery.centre_id}</p>
          )}
        </div>

        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Drop-Off Shelter</p>
          {delivery.shelter ? (
            <div className="mt-2 space-y-1.5">
              <h2 className="text-base font-bold text-winter-900">{delivery.shelter.name}</h2>
              <p className="flex items-center gap-1.5 text-xs text-slate-600">
                <MapPin className="h-3.5 w-3.5 text-winter-600" />
                {delivery.shelter.address}, {delivery.shelter.city}
              </p>
              {delivery.shelter.contact_name && (
                <p className="flex items-center gap-1.5 text-xs font-medium text-winter-800">
                  <Phone className="h-3.5 w-3.5 text-warm-500" />
                  {delivery.shelter.contact_name} · {delivery.shelter.contact_phone}
                </p>
              )}
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">{delivery.shelter_id}</p>
          )}
        </div>
      </div>

      {/* Shelter Receipt Confirmation */}
      {delivery.status === 'delivered' && (
        <div className="card p-6">
          <h2 className="text-base font-bold text-winter-900">Shelter Receipt Confirmation</h2>
          {delivery.receipt_status !== 'pending' ? (
            <div className="mt-3 space-y-1.5 text-sm">
              <div className="flex items-center gap-2">
                <StatusBadge status={delivery.receipt_status} />
                <span className="font-semibold text-winter-900">
                  Received {delivery.received_qty} of {delivery.qty} unit(s)
                </span>
              </div>
              <p className="text-xs text-slate-500">Confirmed on {formatDateTime(delivery.receipt_at)}</p>
              {delivery.receipt_note && <p className="text-xs text-slate-700">Note: {delivery.receipt_note}</p>}
            </div>
          ) : canShelterReceipt ? (
            <form onSubmit={handleSubmit(onConfirmReceipt)} className="mt-4 space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="received_qty" className="block text-sm font-medium text-winter-900">
                    Received Quantity (delivered: {delivery.qty})
                  </label>
                  <input
                    id="received_qty"
                    type="number"
                    min={0}
                    max={delivery.qty}
                    className="input-field mt-1"
                    {...register('received_qty')}
                  />
                  {errors.received_qty && (
                    <p className="mt-1 text-xs text-red-600">{errors.received_qty.message}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="receipt_note" className="block text-sm font-medium text-winter-900">
                    Receipt Note (optional)
                  </label>
                  <input
                    id="receipt_note"
                    type="text"
                    placeholder="All items arrived intact"
                    className="input-field mt-1"
                    {...register('note')}
                  />
                  {errors.note && <p className="mt-1 text-xs text-red-600">{errors.note.message}</p>}
                </div>
              </div>

              {watchedReceived < delivery.qty && watchedReceived >= 0 && (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Entering fewer than {delivery.qty} units will mark this receipt as a discrepancy.
                  </span>
                </div>
              )}

              <button type="submit" disabled={submittingReceipt} className="btn-primary">
                {submittingReceipt ? 'Confirming...' : 'Confirm Receipt'}
              </button>
            </form>
          ) : (
            <p className="mt-2 text-xs text-slate-500">Waiting for the destination shelter manager to confirm receipt.</p>
          )}
        </div>
      )}
    </div>
  );
}
