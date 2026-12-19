import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, PackagePlus } from 'lucide-react';
import { donationsApi, placesApi } from '../../api/endpoints';
import { normalizeApiError } from '../../api/client';
import { DonationImageUploader, type StagedImage } from '../../components/donations/DonationImages';
import { ErrorBanner } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { Place } from '../../types/api';

const donationSchema = z.object({
  centre_id: z.string().min(1, 'Collection centre is required'),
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
  condition: z.enum(['new', 'good', 'needs_inspection']),
  size: z.string().trim().max(20, 'Size must be at most 20 characters').optional(),
  description: z.string().trim().max(500, 'Description must be at most 500 characters').optional(),
});

type DonationFormInput = z.input<typeof donationSchema>;
type DonationFormValues = z.output<typeof donationSchema>;

export function AddDonationPage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [centres, setCentres] = useState<Place[]>([]);
  const [stagedImages, setStagedImages] = useState<StagedImage[]>([]);
  const [error, setError] = useState<string | null>(null);

  const isCentreManager = user?.role === 'CENTRE_MANAGER';

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<DonationFormInput, unknown, DonationFormValues>({
    resolver: zodResolver(donationSchema),
    defaultValues: {
      centre_id: user?.centre_id || '',
      category: 'blankets',
      quantity: 10,
      condition: 'new',
      size: '',
      description: '',
    },
  });

  useEffect(() => {
    placesApi
      .listCentres({ limit: 100 })
      .then((res) => {
        setCentres(res.items);
        if (isCentreManager && user?.centre_id) {
          setValue('centre_id', user.centre_id);
        } else if (res.items.length > 0 && !user?.centre_id) {
          setValue('centre_id', res.items[0].id);
        }
      })
      .catch((err) => setError(normalizeApiError(err).message));
  }, [isCentreManager, user?.centre_id, setValue]);

  const onSubmit = async (values: DonationFormValues) => {
    setError(null);
    try {
      const created = await donationsApi.createDonation({
        centre_id: isCentreManager ? undefined : values.centre_id,
        category: values.category,
        quantity: values.quantity,
        condition: values.condition,
        size: values.size || undefined,
        description: values.description || undefined,
        image_keys: stagedImages.length > 0 ? stagedImages.map((img) => img.key) : undefined,
      });
      toast.success('Donation registered', `Batch ${created.id} added to inventory.`);
      navigate(`/donations/${created.id}`);
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link to="/donations" className="inline-flex items-center gap-1.5 text-xs font-semibold text-winter-700 hover:underline">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Inventory
      </Link>

      <div className="card p-6 sm:p-8">
        <div className="flex items-center gap-2.5 text-winter-900">
          <PackagePlus className="h-5 w-5 text-winter-600" />
          <h1 className="text-xl font-bold">Register New Donation</h1>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Damaged, torn, soiled, or unsafe items cannot be registered (`needs_inspection` items are held until approved).
        </p>

        {error && (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="centre_id" className="block text-sm font-medium text-winter-900">
              Collection Centre
            </label>
            <select
              id="centre_id"
              disabled={isCentreManager}
              className="input-field mt-1"
              {...register('centre_id')}
            >
              <option value="">Select a centre</option>
              {centres.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.city})
                </option>
              ))}
            </select>
            {errors.centre_id && <p className="mt-1 text-xs text-red-600">{errors.centre_id.message}</p>}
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
              {errors.category && <p className="mt-1 text-xs text-red-600">{errors.category.message}</p>}
            </div>

            <div>
              <label htmlFor="condition" className="block text-sm font-medium text-winter-900">
                Condition
              </label>
              <select id="condition" className="input-field mt-1" {...register('condition')}>
                <option value="new">New (distributable)</option>
                <option value="good">Good (distributable)</option>
                <option value="needs_inspection">Needs Inspection (held back)</option>
              </select>
              {errors.condition && <p className="mt-1 text-xs text-red-600">{errors.condition.message}</p>}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="quantity" className="block text-sm font-medium text-winter-900">
                Quantity
              </label>
              <input id="quantity" type="number" min={1} max={100000} className="input-field mt-1" {...register('quantity')} />
              {errors.quantity && <p className="mt-1 text-xs text-red-600">{errors.quantity.message}</p>}
            </div>

            <div>
              <label htmlFor="size" className="block text-sm font-medium text-winter-900">
                Size (optional)
              </label>
              <input id="size" type="text" placeholder="e.g. L, XL, standard" className="input-field mt-1" {...register('size')} />
              {errors.size && <p className="mt-1 text-xs text-red-600">{errors.size.message}</p>}
            </div>
          </div>

          <div>
            <label htmlFor="description" className="block text-sm font-medium text-winter-900">
              Description (optional)
            </label>
            <textarea
              id="description"
              rows={3}
              placeholder="Thermal fleece blankets, packed in sets of 5..."
              className="input-field mt-1"
              {...register('description')}
            />
            {errors.description && <p className="mt-1 text-xs text-red-600">{errors.description.message}</p>}
          </div>

          <DonationImageUploader
            centreId={isCentreManager ? user?.centre_id || undefined : watch('centre_id') || undefined}
            staged={stagedImages}
            onStagedChange={setStagedImages}
            disabled={isSubmitting}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Link to="/donations" className="btn-secondary">
              Cancel
            </Link>
            <button type="submit" disabled={isSubmitting} className="btn-primary">
              {isSubmitting ? 'Registering...' : 'Register Donation'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
