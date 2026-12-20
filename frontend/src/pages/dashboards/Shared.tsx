
import { useEffect, useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { EmptyState, StatCard } from "../../components/EmptyState";
import { api } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import type { AnalyticsOverview } from "../../lib/types";

type ProfileForm = {
  name: string;
};

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-navy">
        {label}
      </span>
      <input
        type="text"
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
// PROFILE AND SETTINGS PAGE
// ==========================================

export function ProfileSettings() {
  const { user, refreshProfile } = useAuth();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<ProfileForm>({
    name: user?.name ?? "",
  });

  const [editing, setEditing] = useState(false);
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (user) {
      setForm({ name: user.name ?? "" });
    }
  }, [user]);

  const mutation = useMutation({
    mutationFn: async () => {
      const name = form.name.trim();

      if (!name) {
        throw new Error("Name cannot be empty.");
      }

      return (
        await api.put("/me", { name })
      ).data;
    },

    onSuccess: async () => {
      await refreshProfile();
      await queryClient.invalidateQueries({ queryKey: ["profile"] });

      setEditing(false);
      setSuccess("Your account name has been updated successfully!");

      window.setTimeout(() => setSuccess(""), 4000);
    },
  });

  const roleName =
  user?.role === "NGO_ADMIN"
    ? "NGO Administrator"
    : user?.role === "CENTRE_MANAGER"
      ? "Donation Centre Manager"
      : user?.role === "SHELTER_MANAGER"
        ? "Shelter Manager"
        : user?.role === "VOLUNTEER"
          ? "Volunteer"
          : "User";

  if (!user) {
    return (
      <div className="rounded-2xl bg-white p-8 shadow-sm">
        Please log in to view your profile.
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
          Manage your account information and settings.
        </p>
      </div>

      {/* ACCOUNT INFORMATION */}

      <div className="card mb-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">

          <div className="flex items-center gap-4">

            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-sky text-xl font-semibold text-navy">
              {user.name?.charAt(0).toUpperCase() ?? "U"}
            </div>

            <div>
              <h2 className="text-lg font-semibold text-navy">
                {user.name}
              </h2>

              <p className="text-sm text-navy/60">
                {user.email}
              </p>

              <span className="mt-1 inline-block rounded-full bg-sky px-3 py-1 text-xs text-navy">
                {roleName}
              </span>
            </div>

          </div>

          <button
            type="button"
            onClick={() => {
              setForm({ name: user.name ?? "" });
              setEditing(!editing);
              mutation.reset();
            }}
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
          {mutation.error instanceof Error
            ? mutation.error.message
            : "Unable to update your profile. Please try again."}
        </div>
      )}

      {/* PROFILE FORM */}

      <div className="card p-6 md:p-8">

        <div className="mb-6">
          <h2 className="font-serif text-2xl text-navy">
            Personal Information
          </h2>

          <p className="mt-2 text-sm text-navy/60">
            Update your account name.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">

          <Field
            label="Full Name"
            value={form.name}
            onChange={(value) =>
              setForm({ name: value })
            }
            placeholder="Enter your full name"
          />

          <div className="block">
            <span className="mb-2 block text-sm font-medium text-navy">
              Email Address
            </span>

            <input
              type="email"
              value={user.email}
              disabled
              className="w-full rounded-xl border border-sand bg-cream px-4 py-3 text-sm text-navy/60"
            />

            <p className="mt-1 text-xs text-navy/50">
              Your registered email cannot be changed here.
            </p>
          </div>

          <div className="block">
            <span className="mb-2 block text-sm font-medium text-navy">
              Account Role
            </span>

            <input
              type="text"
              value={roleName}
              disabled
              className="w-full rounded-xl border border-sand bg-cream px-4 py-3 text-sm text-navy/60"
            />
          </div>

          <div className="block">
            <span className="mb-2 block text-sm font-medium text-navy">
              Account Status
            </span>

            <div className="w-full rounded-xl border border-sand bg-green-50 px-4 py-3 text-sm text-forest">
              Active account
            </div>
          </div>

        </div>

        {/* SAVE BUTTON */}

        {editing && (
          <div className="mt-8 flex flex-wrap gap-3 border-t border-sand pt-6">

            <button
              type="button"
              onClick={() => mutation.mutate()}
              disabled={mutation.isPending || !form.name.trim()}
              className="rounded-xl bg-orange px-7 py-3 font-medium text-white transition hover:opacity-90 disabled:opacity-50"
            >
              {mutation.isPending ? "Saving..." : "Save Changes"}
            </button>

            <button
              type="button"
              onClick={() => {
                setForm({ name: user.name ?? "" });
                setEditing(false);
                mutation.reset();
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

          <div className="flex items-center justify-between gap-4 py-4">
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

          <div className="flex items-center justify-between gap-4 py-4">
  <div>
    <p className="font-medium text-navy">
      Account Status
    </p>

    <p className="mt-1 text-sm text-navy/60">
      Your current account status
    </p>
  </div>

  <span className="rounded-full bg-green-50 px-3 py-2 text-xs text-forest">
    {user.active ? "Active" : "Inactive"}
  </span>
</div>

          <div className="flex items-center justify-between gap-4 py-4">
            <div>
              <p className="font-medium text-navy">
                Account Created
              </p>

              <p className="mt-1 text-sm text-navy/60">
                Registration date
              </p>
            </div>

            <span className="text-sm text-navy/70">
              {user.created_at
                ? new Date(user.created_at).toLocaleDateString()
                : "Not available"}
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
