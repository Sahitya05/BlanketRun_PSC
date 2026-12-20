import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";
import { Footer, PublicNav } from "../components/PublicNav";
import { normalizeApiError } from "../api/client";

const schema = z
  .object({
    name: z.string().trim().min(2, "Enter your full name").max(80),
    email: z.string().trim().email("Enter a valid email"),
    password: z
      .string()
      .min(8, "Password must contain at least 8 characters")
      .max(128),
    confirm_password: z.string().min(8, "Confirm your password"),
    role: z.enum([
      "ngo_admin",
      "centre_manager",
      "shelter_manager",
      "volunteer",
    ]),
    accepted_terms: z.boolean().refine(
      (value) => value === true,
      "Please accept the terms and conditions"
    ),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: "Passwords do not match",
    path: ["confirm_password"],
  });

type Form = z.infer<typeof schema>;

const roles: {
  id: Form["role"];
  title: string;
  text: string;
}[] = [
  {
    id: "ngo_admin",
    title: "NGO Administrator",
    text: "Oversee organisation matching, reservations, and reports.",
  },
  {
    id: "centre_manager",
    title: "Donation Centre Manager",
    text: "Create and manage winter donation inventory.",
  },
  {
    id: "shelter_manager",
    title: "Shelter Manager",
    text: "Request essentials and confirm deliveries.",
  },
  {
    id: "volunteer",
    title: "Volunteer",
    text: "Pick up donations and deliver them to shelters.",
  },
];

export function Register() {
  const navigate = useNavigate();
  const [error, setError] = useState("");

  const form = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      confirm_password: "",
      role: "volunteer",
      accepted_terms: false,
    },
  });

  const selected = form.watch("role");

  async function onSubmit(values: Form) {
    setError("");

    try {
      const response = await fetch(
        `${import.meta.env.VITE_API_BASE_URL}/auth/register`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: values.name,
            email: values.email,
            password: values.password,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message ||
            data.detail ||
            `Registration failed (${response.status})`
        );
      }

      navigate(
        `/confirm-email?email=${encodeURIComponent(values.email)}`
      );
    } catch (err) {
      const apiError = normalizeApiError(err);

      setError(
        err instanceof Error
          ? err.message
          : apiError.message || "Registration failed. Please try again."
      );
    }
  }

  return (
    <div>
      <PublicNav />

      <div className="mx-auto max-w-3xl px-4 py-12">
        <h1 className="font-serif text-4xl">Create your account</h1>

        <p className="mt-2 text-navy/70">
          Choose a role. You cannot register as a platform super-administrator.
        </p>

        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="mt-8 space-y-5"
        >
          <div className="grid gap-3 md:grid-cols-2">
            {roles.map((role) => (
              <button
                type="button"
                key={role.id}
                onClick={() => form.setValue("role", role.id)}
                className={`rounded-2xl border p-4 text-left ${
                  selected === role.id
                    ? "border-ember bg-sky"
                    : "border-sand bg-white"
                }`}
              >
                <p className="font-medium">{role.title}</p>
                <p className="mt-1 text-sm text-navy/70">{role.text}</p>
              </button>
            ))}
          </div>

          <div>
            <input
              className="input"
              placeholder="Full name"
              {...form.register("name")}
            />
            {form.formState.errors.name && (
              <p className="mt-1 text-sm text-ember">
                {form.formState.errors.name.message}
              </p>
            )}
          </div>

          <div>
            <input
              className="input"
              placeholder="Email"
              type="email"
              {...form.register("email")}
            />
            {form.formState.errors.email && (
              <p className="mt-1 text-sm text-ember">
                {form.formState.errors.email.message}
              </p>
            )}
          </div>

          <div>
            <input
              className="input"
              placeholder="Password"
              type="password"
              {...form.register("password")}
            />
            {form.formState.errors.password && (
              <p className="mt-1 text-sm text-ember">
                {form.formState.errors.password.message}
              </p>
            )}
          </div>

          <div>
            <input
              className="input"
              placeholder="Confirm password"
              type="password"
              {...form.register("confirm_password")}
            />
            {form.formState.errors.confirm_password && (
              <p className="mt-1 text-sm text-ember">
                {form.formState.errors.confirm_password.message}
              </p>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              {...form.register("accepted_terms")}
            />
            I accept the terms and conditions
          </label>

          {form.formState.errors.accepted_terms && (
            <p className="text-sm text-ember">
              {form.formState.errors.accepted_terms.message}
            </p>
          )}

          {error && (
            <p className="text-sm text-ember" role="alert">
              {error}
            </p>
          )}

          <button
            className="btn-primary w-full"
            type="submit"
            disabled={form.formState.isSubmitting}
          >
            {form.formState.isSubmitting
              ? "Creating account..."
              : "Sign up"}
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