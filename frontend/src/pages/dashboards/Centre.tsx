import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { DashboardLayout } from "../../components/DashboardLayout";
import { Overview, Placeholder, ProfileSettings } from "./Shared";

export function CentreLayout() {
  return (
    <DashboardLayout
      title="Donation Centre"
      items={[
        { to: "/centre/dashboard", label: "Overview" },
        { to: "/centre/profile", label: "Centre profile" },
        { to: "/centre/donations", label: "Donations" },
        { to: "/centre/donations/new", label: "New donation" },
        { to: "/centre/reservations", label: "Reservations" },
        { to: "/centre/deliveries", label: "Deliveries" },
        { to: "/centre/settings", label: "Settings" },
      ]}
    />
  );
}

export function CentreDashboard() {
  return (
    <Overview
      title="Donation centre overview"
      emptyTitle="No donations added yet."
      emptyBody="Create a donation after Phase 4 lands. Inventory counts are live queries, currently zero."
      stats={[
        { key: "total_donations", label: "Donations" },
        { key: "available_items", label: "Available items" },
        { key: "reserved_items", label: "Reserved items" },
        { key: "active_deliveries", label: "Deliveries" },
      ]}
    />
  );
}

export function CentreDonations() {
 const {data=[],isLoading}=useQuery({queryKey:["centre-donations"],queryFn:async()=>(await api.get("/centre/donations")).data});
 return <div><h1 className="font-serif text-3xl">Winter donations</h1><p className="mt-2 text-navy/65">Inventory published by your donation centre.</p>{isLoading?<p className="mt-6">Loading inventory…</p>:data.length===0?<div className="card mt-6">No donations added yet. Start by listing your first winter essential.</div>:<div className="mt-6 grid gap-3 md:grid-cols-2">{data.map((d:any)=><article className="card" key={d.id}><div className="flex justify-between gap-3"><h2 className="font-serif text-xl">{d.item_name}</h2><span className="rounded-full bg-sky px-3 py-1 text-xs">{d.category}</span></div><p className="mt-3 text-sm text-navy/65">Available: {d.available_quantity} of {d.quantity}</p><p className="mt-1 text-sm">Condition: {d.condition}</p><p className="mt-1 text-sm">Pickup: {d.pickup_location}</p></article>)}</div>}</div>;
}
export function CentreDonationNew() {
  const [message,setMessage]=useState("");
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const data=new FormData(e.currentTarget);
    try { await api.post("/centre/donations",{item_name:data.get("item_name"),category:data.get("category"),description:data.get("description"),quantity:Number(data.get("quantity")),condition:data.get("condition"),pickup_location:data.get("pickup_location"),available:true}); setMessage("Donation saved to your inventory."); e.currentTarget.reset(); }
    catch(err:any) { setMessage(err?.response?.data?.detail || "Could not save donation."); }
  }
  return <div><h1 className="font-serif text-3xl">Add winter donation</h1><p className="mt-2 text-navy/65">Every item listed here becomes available for genuine shelter matching.</p><form onSubmit={submit} className="card mt-6 grid max-w-2xl gap-4">
    <label className="text-sm">Item name<input name="item_name" required minLength={2} className="input mt-1" placeholder="Warm woollen blankets"/></label>
    <label className="text-sm">Category<select name="category" className="input mt-1"><option value="blankets">Blankets</option><option value="jackets">Jackets</option><option value="sweaters">Sweaters</option><option value="socks">Socks</option><option value="accessories">Winter accessories</option><option value="other">Other winter essentials</option></select></label>
    <label className="text-sm">Quantity<input name="quantity" type="number" min="1" required className="input mt-1"/></label>
    <label className="text-sm">Condition<select name="condition" className="input mt-1"><option value="new">New</option><option value="like_new">Like new</option><option value="good">Good</option><option value="fair">Fair</option></select></label>
    <label className="text-sm">Pickup location<input name="pickup_location" required className="input mt-1"/></label>
    <label className="text-sm">Description<textarea name="description" className="input mt-1" rows={3}/></label>
    {message && <p role="status" className="text-sm text-forest">{message}</p>}<button className="btn-primary">Save donation</button>
  </form></div>;
}
export function CentreReservations() {
  return <Placeholder title="Reservations" body="No reservations yet." />;
}
export function CentreDeliveries() {
  return <Placeholder title="Deliveries" body="No delivery tasks assigned." />;
}
export function CentreProfile() {
  return <ProfileSettings />;
}
export function CentreSettings() {
  return <ProfileSettings />;
}
