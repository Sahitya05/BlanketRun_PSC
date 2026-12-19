import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, ClipboardPlus } from 'lucide-react';
import { placesApi, requestsApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { ErrorBanner } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { Place } from '../../types/api';

const requestSchema = z.object({
  shelter_id: z.string().min(1, 'Shelter is required'),
  category: z.enum([
    'blankets',
    'winter_jackets',
    'sweaters',
    'socks',
    'winter_accessories',
    'other_winter_essentials',
  ]),
  quantity: z.coerce
    .number()
    .int('Quantity must be a whole number')
    .min(1, 'Quantity must be at least 1')
    .max(100000, 'Quantity must be at most 100,000'),
  urgency: z.enum(['critical', 'high', 'medium', 'low']),
  size: z.string().trim().max(20, 'Size must be at most 20 characters').optional(),
  notes: z.string().trim().max(500, 'Notes must be at most 500 characters').optional(),
});

type RequestFormInput = z.input<typeof requestSchema>;
type RequestFormValues = z.output<typeof requestSchema>;

export function CreateRequestPage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [shelters, setShelters] = useState<Place[]>([]);
  const [error, setError] = useState<string | null>(null);

  const isShelterManager = user?.role === 'SHELTER_MANAGER';

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RequestFormInput, unknown, RequestFormValues>({
    resolver: zodResolver(requestSchema),
    defaultValues: {
      shelter_id: user?.shelter_id || '',
      category: 'blankets',
      quantity: 20,
      urgency: 'high',
      size: '',
      notes: '',
    },
  });

  useEffect(() => {
    placesApi
      .listShelters({ limit: 100 })
      .then((res) => {
        setShelters(res.items);
        if (isShelterManager && user?.shelter_id) {
          setValue('shelter_id', user.shelter_id);
        } else if (res.items.length > 0 && !user?.shelter_id) {
          setValue('shelter_id', res.items[0].id);
        }
      })
      .catch((err) => setError(normalizeApiError(err).message));
  }, [isShelterManager, user?.shelter_id, setValue]);

  const onSubmit = async (values: RequestFormValues) => {
    setError(null);
    try {
      const created = await requestsApi.createRequest({
        shelter_id: isShelterManager ? undefined : values.shelter_id,
        category: values.category,
        quantity: values.quantity,
        urgency: values.urgency,
        size: values.size || undefined,
        notes: values.notes || undefined,
      });
      toast.success('Shelter request created', `Request ${created.id} (${created.status}) created.`);
      navigate('/requests');
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link to="/requests" className="inline-flex items-center gap-1.5 text-xs font-semibold text-winter-700 hover:underline">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Shelter Requests
      </Link>

      <div className="card p-6 sm:p-8">
        <div className="flex items-center gap-2.5 text-winter-900">
          <ClipboardPlus className="h-5 w-5 text-warm-500" />
          <h1 className="text-xl font-bold">Create Shelter Request</h1>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Specify item category, quantity, and urgency so volunteers and centres can match stock.
        </p>

        {error && (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="shelter_id" className="block text-sm font-medium text-winter-900">
              Shelter
            </label>
            <select
              id="shelter_id"
              disabled={isShelterManager}
              className="input-field mt-1"
              {...register('shelter_id')}
            >
              <option value="">Select a shelter</option>
              {shelters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.city})
                </option>
              ))}
            </select>
            {errors.shelter_id && <p className="mt-1 text-xs text-red-600">{errors.shelter_id.message}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="category" className="block text-sm font-medium text-winter-900">
                Category
              </label>
              <select id="category" className="input-field mt-1" {...register('category')}>
                <option value="blankets">Blankets</option>
                <option value="winter_jackets">Winter Jackets</option>
                <option value="sweaters">Sweaters</option>
                <option value="socks">Socks</option>
                <option value="winter_accessories">Winter Accessories</option>
                <option value="other_winter_essentials">Other Winter Essentials</option>
              </select>
            </div>

            <div>
              <label htmlFor="urgency" className="block text-sm font-medium text-winter-900">
                Urgency
              </label>
              <select id="urgency" className="input-field mt-1" {...register('urgency')}>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="quantity" className="block text-sm font-medium text-winter-900">
                Quantity Needed
              </label>
              <input id="quantity" type="number" min={1} max={100000} className="input-field mt-1" {...register('quantity')} />
              {errors.quantity && <p className="mt-1 text-xs text-red-600">{errors.quantity.message}</p>}
            </div>

            <div>
              <label htmlFor="size" className="block text-sm font-medium text-winter-900">
                Size Requirement (optional)
              </label>
              <input id="size" type="text" placeholder="Any size if blank" className="input-field mt-1" {...register('size')} />
              {errors.size && <p className="mt-1 text-xs text-red-600">{errors.size.message}</p>}
            </div>
          </div>

          <div>
            <label htmlFor="notes" className="block text-sm font-medium text-winter-900">
              Notes (optional)
            </label>
            <textarea
              id="notes"
              rows={3}
              placeholder="Night temperatures dropping below 6°C; priority on adult thermal blankets."
              className="input-field mt-1"
              {...register('notes')}
            />
            {errors.notes && <p className="mt-1 text-xs text-red-600">{errors.notes.message}</p>}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Link to="/requests" className="btn-secondary">
              Cancel
            </Link>
            <button type="submit" disabled={isSubmitting} className="btn-primary">
              {isSubmitting ? 'Submitting...' : 'Create Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
