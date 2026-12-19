import { Link, NavLink } from "react-router-dom";
import { Logo } from "./Logo";

export function PublicNav() {
  return (
    <header className="sticky top-0 z-20 border-b border-sand/80 bg-ivory/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link to="/" className="flex items-center gap-2">
          <Logo className="h-9 w-9" />
          <span className="font-serif text-xl">BlanketRun</span>
        </Link>
        <nav className="hidden items-center gap-6 text-sm md:flex">
          <NavLink to="/about" className="hover:text-ember">
            About
          </NavLink>
          <NavLink to="/how-it-works" className="hover:text-ember">
            How it works
          </NavLink>
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/login" className="btn-secondary px-4 py-2 text-sm">
            Login
          </Link>
          <Link to="/register" className="btn-primary px-4 py-2 text-sm">
            Register
          </Link>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-sand bg-cream/70">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-navy/70 md:flex-row md:items-center md:justify-between">
        <p>BlanketRun — Every Blanket Finds a Home.</p>
        <p>No fabricated impact numbers. Real people create every record.</p>
      </div>
    </footer>
  );
}
