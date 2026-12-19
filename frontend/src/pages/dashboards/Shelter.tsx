import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { DashboardLayout } from "../../components/DashboardLayout";
import { Overview, Placeholder, ProfileSettings } from "./Shared";

export function ShelterLayout() {
  return (
    <DashboardLayout
      title="Shelter"
      items={[
        { to: "/shelter/dashboard", label: "Overview" },
        { to: "/shelter/profile", label: "Shelter profile" },
        { to: "/shelter/requests", label: "Requests" },
        { to: "/shelter/requests/new", label: "New request" },
        { to: "/shelter/matches", label: "Matches" },
        { to: "/shelter/deliveries", label: "Deliveries" },
        { to: "/shelter/settings", label: "Settings" },
      ]}
    />
  );
}

export function ShelterDashboard() {
  return (
    <Overview
      title="Shelter overview"
      emptyTitle="No shelter requests available."
      emptyBody="When you create requests, matching and deliveries will appear here with real counts."
      stats={[
        { key: "open_requests", label: "Open requests" },
        { key: "fulfilled_requests", label: "Fulfilled" },
        { key: "active_reservations", label: "Reservations" },
        { key: "active_deliveries", label: "In delivery" },
      ]}
    />
  );
}

export function ShelterRequests() {
 const {data=[],isLoading}=useQuery({queryKey:["shelter-requests"],queryFn:async()=>(await api.get("/shelter/requests")).data});
 return <div><h1 className="font-serif text-3xl">Shelter requests</h1><p className="mt-2 text-navy/65">Your active and previous winter essentials requests.</p>{isLoading?<p className="mt-6">Loading requests…</p>:data.length===0?<div className="card mt-6">No shelter requests available. Create a request to let donation centres know what is needed.</div>:<div className="mt-6 grid gap-3 md:grid-cols-2">{data.map((r:any)=><article className="card" key={r.id}><div className="flex justify-between"><h2 className="font-serif text-xl">{r.item_name}</h2><span className="rounded-full bg-sky px-3 py-1 text-xs">{r.status}</span></div><p className="mt-3 text-sm">Category: {r.category}</p><p className="mt-1 text-sm">Quantity: {r.required_quantity}</p><p className="mt-1 text-sm">Urgency: {r.urgency}</p></article>)}</div>}</div>;
}
export function ShelterRequestNew() {
 const [message,setMessage]=useState("");
 async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();const d=new FormData(e.currentTarget);try{await api.post("/shelter/requests",{item_name:d.get("item_name"),category:d.get("category"),required_quantity:Number(d.get("required_quantity")),urgency:d.get("urgency"),description:d.get("description"),notes:d.get("notes")});setMessage("Shelter request submitted.");e.currentTarget.reset();}catch(err:any){setMessage(err?.response?.data?.detail||"Could not submit request.");}}
 return <div><h1 className="font-serif text-3xl">Request winter essentials</h1><p className="mt-2 text-navy/65">Share your shelter's current needs with donation centres.</p><form onSubmit={submit} className="card mt-6 grid max-w-2xl gap-4">
 <label className="text-sm">Item needed<input name="item_name" required className="input mt-1" placeholder="Thermal blankets"/></label>
 <label className="text-sm">Category<select name="category" className="input mt-1"><option value="blankets">Blankets</option><option value="jackets">Jackets</option><option value="sweaters">Sweaters</option><option value="socks">Socks</option><option value="accessories">Winter accessories</option><option value="other">Other</option></select></label>
 <label className="text-sm">Required quantity<input name="required_quantity" type="number" min="1" required className="input mt-1"/></label>
 <label className="text-sm">Urgency<select name="urgency" className="input mt-1"><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
 <label className="text-sm">Description<textarea name="description" className="input mt-1" rows={3}/></label><label className="text-sm">Additional notes<textarea name="notes" className="input mt-1" rows={2}/></label>
 {message&&<p role="status" className="text-sm text-forest">{message}</p>}<button className="btn-primary">Submit request</button>
 </form></div>;
}
export function ShelterMatches() {
  return <Placeholder title="Recommended matches" body="Matching runs against real donations only." />;
}
export function ShelterDeliveries() {
  return <Placeholder title="Deliveries" body="No delivery tasks assigned." />;
}
export function ShelterProfile() {
  return <ProfileSettings />;
}
export function ShelterSettings() {
  return <ProfileSettings />;
}
