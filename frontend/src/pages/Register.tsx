import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";
import { Footer, PublicNav } from "../components/PublicNav";
import { useAuth } from "../lib/auth";
import type { UserRole } from "../lib/types";

const schema = z
  .object({
    full_name: z.string().min(2),
    email: z.string().email(),
    phone: z.string().min(7),
    password: z.string().min(8),
    confirm_password: z.string().min(8),
    role: z.enum(["ngo_admin", "centre_manager", "shelter_manager", "volunteer"]),
    accepted_terms: z.literal(true),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: "Passwords do not match",
    path: ["confirm_password"],
  });

type Form = z.infer<typeof schema>;

const roles: { id: Form["role"]; title: string; text: string }[] = [
  { id: "ngo_admin", title: "NGO Administrator", text: "Oversee organisation matching, reservations, and reports." },
  { id: "centre_manager", title: "Donation Centre Manager", text: "Create and manage winter donation inventory." },
  { id: "shelter_manager", title: "Shelter Manager", text: "Request essentials and confirm deliveries." },
  { id: "volunteer", title: "Volunteer", text: "Pick up donations and deliver them to shelters." },
];

export function Register() {
  const { register: createAccount } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const form = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { role: "volunteer", accepted_terms: true },
  });
  const selected = form.watch("role");

  async function onSubmit(values: Form) {
    setError("");
    try {
      await createAccount(values);
      navigate("/onboarding");
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        "Registration failed. Try a different email.";
      setError(typeof message === "string" ? message : "Registration failed");
    }
  }

  return (
    <div>
      <PublicNav />
      <div className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="font-serif text-4xl">Create your account</h1>
        <p className="mt-2 text-navy/70">Choose a role. You cannot register as a platform super-administrator.</p>
        <form onSubmit={form.handleSubmit(onSubmit)} className="mt-8 space-y-5">
          <div className="grid gap-3 md:grid-cols-2">
            {roles.map((role) => (
              <button
                type="button"
                key={role.id}
                onClick={() => form.setValue("role", role.id as UserRole as Form["role"])}
                className={`rounded-2xl border p-4 text-left ${selected === role.id ? "border-ember bg-sky" : "border-sand bg-white"}`}
              >
                <p className="font-medium">{role.title}</p>
                <p className="mt-1 text-sm text-navy/70">{role.text}</p>
              </button>
            ))}
          </div>
          <input className="input" placeholder="Full name" {...form.register("full_name")} />
          <input className="input" placeholder="Email" type="email" {...form.register("email")} />
          <input className="input" placeholder="Phone" {...form.register("phone")} />
          <input className="input" placeholder="Password" type="password" {...form.register("password")} />
          <input className="input" placeholder="Confirm password" type="password" {...form.register("confirm_password")} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" {...form.register("accepted_terms")} />I accept the terms and conditions
          </label>
          {error ? <p className="text-sm text-ember">{error}</p> : null}
          <button className="btn-primary w-full" type="submit">
            Sign up
          </button>
        </form>
        <p className="mt-4 text-sm">
          Already have an account? <Link to="/login">Login</Link>
        </p>
      </div>
      <Footer />
    </div>
  );
}
