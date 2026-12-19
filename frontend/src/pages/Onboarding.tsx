import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ROLE_HOME, ROLE_LABEL } from "../lib/types";

export function Onboarding() {
  const { user, refreshMe } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    organisation_name: "",
    address: "",
    contact: user?.phone ?? "",
    operating_hours: "",
    capacity: "",
    location: "",
    availability: "",
    preferred_delivery_area: "",
    transport: "",
  });

  if (!user) return null;
  const role = user.role;

  function set(name: string, value: string) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const payload: Record<string, unknown> = { ...form };
    if (form.capacity) payload.capacity = Number(form.capacity);
    else delete payload.capacity;
    try {
      await api.put("/profiles/me", payload);
      await refreshMe();
      navigate(ROLE_HOME[role]);
    } catch {
      setError("Please complete the required fields for your role.");
    }
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <h1 className="font-serif text-4xl">Set up your profile</h1>
      <p className="mt-2 text-navy/70">{ROLE_LABEL[user.role]}</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4">
        {user.role === "volunteer" ? (
          <>
            <input className="input" placeholder="Location" value={form.location} onChange={(e) => set("location", e.target.value)} />
            <input className="input" placeholder="Availability" value={form.availability} onChange={(e) => set("availability", e.target.value)} />
            <input
              className="input"
              placeholder="Preferred delivery area"
              value={form.preferred_delivery_area}
              onChange={(e) => set("preferred_delivery_area", e.target.value)}
            />
            <input className="input" placeholder="Transport (optional)" value={form.transport} onChange={(e) => set("transport", e.target.value)} />
          </>
        ) : (
          <>
            <input
              className="input"
              placeholder={user.role === "ngo_admin" ? "Organisation name" : user.role === "centre_manager" ? "Donation centre name" : "Shelter name"}
              value={form.organisation_name}
              onChange={(e) => set("organisation_name", e.target.value)}
            />
            <input className="input" placeholder="Address" value={form.address} onChange={(e) => set("address", e.target.value)} />
            <input className="input" placeholder="Contact information" value={form.contact} onChange={(e) => set("contact", e.target.value)} />
            {user.role === "centre_manager" ? (
              <input className="input" placeholder="Operating hours" value={form.operating_hours} onChange={(e) => set("operating_hours", e.target.value)} />
            ) : null}
            {user.role === "shelter_manager" ? (
              <input className="input" placeholder="Capacity (optional)" value={form.capacity} onChange={(e) => set("capacity", e.target.value)} />
            ) : null}
          </>
        )}
        {error ? <p className="text-sm text-ember">{error}</p> : null}
        <button className="btn-primary w-full" type="submit">
          Continue to dashboard
        </button>
      </form>
    </div>
  );
}
