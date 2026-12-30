import Link from "next/link";
export default function NotFound() {
  return <div className="mx-auto max-w-xl px-4 py-20"><h1 className="text-xl font-semibold">Page not found</h1><p className="mt-2 text-mute">This address does not match any Curve Lab tool. <Link className="text-accent underline" href="/">Go to the overview</Link> or pick a tool from the menu.</p></div>;
}
