import { useEffect, useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { EmptyState, StatCard } from "../../components/EmptyState";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import type { AnalyticsOverview } from "../../lib/types";


type Profile = {
  role: string;
  onboarding_complete: boolean;
  organisation_id?: string | null;
  organisation_type?: string | null;
  organisation_name?: string | null;
  address?: string | null;
  contact?: string | null;
  operating_hours?: string | null;
  capacity?: number | null;
  location?: string | null;
  availability?: string | null;
  preferred_delivery_area?: string | null;
  transport?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

type ProfileForm = {
  organisation_name: string;
  address: string;
  contact: string;
  operating_hours: string;
  capacity: string;
  location: string;
  availability: string;
  preferred_delivery_area: string;
  transport: string;
};

const emptyForm: ProfileForm = {
  organisation_name: "",
  address: "",
  contact: "",
  operating_hours: "",
  capacity: "",
  location: "",
  availability: "",
  preferred_delivery_area: "",
  transport: "",
};


function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-navy">
        {label}
      </span>

      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-sand bg-white px-4 py-3 text-sm text-navy outline-none transition focus:border-navy focus:ring-2 focus:ring-sky/40"
      />
    </label>
  );
}


export function Overview({
  title,
  emptyTitle,
  emptyBody,
  stats,
}: {
  title: string;
  emptyTitle: string;
  emptyBody: string;
  stats: { key: keyof AnalyticsOverview; label: string }[];
}) {
  const { user } = useAuth();

  const { data } = useQuery({
    queryKey: ["analytics"],
    queryFn: async () =>
      (await api.get<AnalyticsOverview>("/analytics/overview")).data,
  });

  return (
    <div>
      <h1 className="font-serif text-3xl">{title}</h1>

      <p className="mt-1 text-navy/60">
        Signed in as {user?.email}
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((item) => (
          <StatCard
            key={item.label}
            label={item.label}
            value={Number(data?.[item.key] ?? 0)}
          />
        ))}
      </div>

      <div className="mt-6">
        <EmptyState title={emptyTitle} body={emptyBody} />
      </div>
    </div>
  );
}


export function Placeholder({
  title,
  body,
}: {
  title: string;
  body: string;
}) {
  return (
    <div>
      <h1 className="font-serif text-3xl">{title}</h1>

      <div className="mt-6">
        <EmptyState title={title} body={body} />
      </div>
    </div>
  );
}


// ==========================================
// PROFESSIONAL PROFILE AND SETTINGS PAGE
// ==========================================

export function ProfileSettings() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<ProfileForm>(emptyForm);
  const [editing, setEditing] = useState(false);
  const [success, setSuccess] = useState("");

  const {
    data,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["profile"],
    queryFn: async () =>
      (await api.get<Profile>("/profiles/me")).data,
  });

  useEffect(() => {
    if (data) {
      setForm({
        organisation_name: data.organisation_name ?? "",
        address: data.address ?? "",
        contact: data.contact ?? "",
        operating_hours: data.operating_hours ?? "",
        capacity: data.capacity?.toString() ?? "",
        location: data.location ?? "",
        availability: data.availability ?? "",
        preferred_delivery_area: data.preferred_delivery_area ?? "",
        transport: data.transport ?? "",
      });
    }
  }, [data]);

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = {
        organisation_name: form.organisation_name || null,
        address: form.address || null,
        contact: form.contact || null,
        operating_hours: form.operating_hours || null,
        capacity: form.capacity ? Number(form.capacity) : null,
        location: form.location || null,
        availability: form.availability || null,
        preferred_delivery_area:
          form.preferred_delivery_area || null,
        transport: form.transport || null,
      };

      return (await api.put<Profile>("/profiles/me", payload)).data;
    },

    onSuccess: (updatedProfile) => {
      queryClient.setQueryData(["profile"], updatedProfile);
      setEditing(false);
      setSuccess("Your profile has been updated successfully!");

      setTimeout(() => setSuccess(""), 4000);
    },
  });

  const updateField = (
    field: keyof ProfileForm,
    value: string
  ) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const isVolunteer = user?.role === "volunteer";

  const roleName =
    user?.role === "ngo_admin"
      ? "NGO Administrator"
      : user?.role === "centre_manager"
      ? "Donation Centre Manager"
      : user?.role === "shelter_manager"
      ? "Shelter Manager"
      : "Volunteer";

  if (isLoading) {
    return (
      <div className="rounded-2xl bg-white p-8 shadow-sm">
        Loading your profile...
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-2xl bg-white p-8 text-red-600 shadow-sm">
        Unable to load your profile. Please refresh the page.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">

      {/* PAGE HEADING */}

      <div className="mb-8">
        <p className="mb-2 text-sm font-medium text-forest">
          ACCOUNT MANAGEMENT
        </p>

        <h1 className="font-serif text-3xl text-navy">
          Profile & Settings
        </h1>

        <p className="mt-2 text-navy/60">
          Manage your account and organisation information.
        </p>
      </div>


      {/* ACCOUNT INFORMATION */}

      <div className="card mb-6 p-6">

        <div className="flex flex-wrap items-center justify-between gap-4">

          <div className="flex items-center gap-4">

            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-sky text-xl font-semibold text-navy">
              {user?.full_name?.charAt(0).toUpperCase() ?? "U"}
            </div>

            <div>
              <h2 className="text-lg font-semibold text-navy">
                {user?.full_name}
              </h2>

              <p className="text-sm text-navy/60">
                {user?.email}
              </p>

              <span className="mt-1 inline-block rounded-full bg-sky px-3 py-1 text-xs text-navy">
                {roleName}
              </span>
            </div>

          </div>

          <button
            onClick={() => setEditing(!editing)}
            className="rounded-xl bg-navy px-5 py-3 text-sm font-medium text-white transition hover:bg-forest"
          >
            {editing ? "Cancel Editing" : "Edit Profile"}
          </button>

        </div>

      </div>


      {/* SUCCESS MESSAGE */}

      {success && (
        <div className="mb-6 rounded-xl border border-forest/30 bg-green-50 p-4 text-sm text-forest">
          ✓ {success}
        </div>
      )}


      {/* ERROR MESSAGE */}

      {mutation.isError && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Unable to save your profile. Please check your information and try again.
        </div>
      )}


      {/* PROFILE FORM */}

      <div className="card p-6 md:p-8">

        <div className="mb-6">
          <h2 className="font-serif text-2xl text-navy">
            {isVolunteer
              ? "Volunteer Information"
              : "Organisation Information"}
          </h2>

          <p className="mt-2 text-sm text-navy/60">
            Keep your information accurate and up to date.
          </p>
        </div>


        <div className="grid gap-6 md:grid-cols-2">

          {!isVolunteer && (
            <Field
              label="Organisation Name"
              value={form.organisation_name}
              onChange={(v) =>
                updateField("organisation_name", v)
              }
              placeholder="Enter organisation name"
            />
          )}

          <Field
            label={isVolunteer ? "Location" : "Organisation Address"}
            value={isVolunteer ? form.location : form.address}
            onChange={(v) =>
              updateField(
                isVolunteer ? "location" : "address",
                v
              )
            }
            placeholder="Enter address or location"
          />

          <Field
            label="Contact Number"
            value={form.contact}
            onChange={(v) => updateField("contact", v)}
            placeholder="Enter contact number"
          />

          {!isVolunteer && (
            <Field
              label="Operating Hours"
              value={form.operating_hours}
              onChange={(v) =>
                updateField("operating_hours", v)
              }
              placeholder="Example: 9 AM - 6 PM"
            />
          )}

          {user?.role === "shelter_manager" && (
            <Field
              label="Shelter Capacity"
              value={form.capacity}
              onChange={(v) =>
                updateField("capacity", v)
              }
              placeholder="Enter capacity"
              type="number"
            />
          )}

          {isVolunteer && (
            <>
              <Field
                label="Availability"
                value={form.availability}
                onChange={(v) =>
                  updateField("availability", v)
                }
                placeholder="Example: Weekends"
              />

              <Field
                label="Preferred Delivery Area"
                value={form.preferred_delivery_area}
                onChange={(v) =>
                  updateField("preferred_delivery_area", v)
                }
                placeholder="Enter preferred area"
              />

              <Field
                label="Transportation"
                value={form.transport}
                onChange={(v) =>
                  updateField("transport", v)
                }
                placeholder="Example: Two-wheeler"
              />
            </>
          )}

        </div>


        {/* SAVE BUTTON */}

        {editing && (
          <div className="mt-8 flex flex-wrap gap-3 border-t border-sand pt-6">

            <button
              onClick={() => mutation.mutate()}
              disabled={mutation.isPending}
              className="rounded-xl bg-orange px-7 py-3 font-medium text-white transition hover:opacity-90 disabled:opacity-50"
            >
              {mutation.isPending
                ? "Saving..."
                : "Save Changes"}
            </button>

            <button
              onClick={() => {
                if (data) {
                  setForm({
                    organisation_name: data.organisation_name ?? "",
                    address: data.address ?? "",
                    contact: data.contact ?? "",
                    operating_hours: data.operating_hours ?? "",
                    capacity: data.capacity?.toString() ?? "",
                    location: data.location ?? "",
                    availability: data.availability ?? "",
                    preferred_delivery_area:
                      data.preferred_delivery_area ?? "",
                    transport: data.transport ?? "",
                  });
                }

                setEditing(false);
              }}
              className="rounded-xl border border-sand px-7 py-3 text-navy hover:bg-cream"
            >
              Cancel
            </button>

          </div>
        )}

      </div>


      {/* ACCOUNT SETTINGS */}

      <div className="card mt-6 p-6 md:p-8">

        <h2 className="font-serif text-2xl text-navy">
          Account Settings
        </h2>

        <div className="mt-5 divide-y divide-sand">

          <div className="flex items-center justify-between py-4">
            <div>
              <p className="font-medium text-navy">
                Account Role
              </p>

              <p className="mt-1 text-sm text-navy/60">
                Your registered platform role
              </p>
            </div>

            <span className="rounded-full bg-sky px-3 py-2 text-xs text-navy">
              {roleName}
            </span>
          </div>

          <div className="flex items-center justify-between py-4">
            <div>
              <p className="font-medium text-navy">
                Profile Status
              </p>

              <p className="mt-1 text-sm text-navy/60">
                Your onboarding completion status
              </p>
            </div>

            <span className="rounded-full bg-green-50 px-3 py-2 text-xs text-forest">
              {data.onboarding_complete
                ? "Completed"
                : "Incomplete"}
            </span>
          </div>

          <div className="flex items-center justify-between py-4">
            <div>
              <p className="font-medium text-navy">
                Organisation ID
              </p>

              <p className="mt-1 text-sm text-navy/60">
                Your registered organisation reference
              </p>
            </div>

            <span className="text-sm text-navy/70">
              {data.organisation_id ? "Registered" : "Not available"}
            </span>
          </div>

        </div>

      </div>

      <p className="mt-6 text-center text-xs text-navy/50">
        BlanketRun · Every Blanket Finds a Home.
      </p>

    </div>
  );
}