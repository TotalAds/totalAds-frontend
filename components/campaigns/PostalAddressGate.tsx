"use client";
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import apiClient from "@/utils/api/apiClient";
import emailClient from "@/utils/api/emailClient";

const fields = [
  ["companyAddress", "Street address", "street-address", 255],
  ["companyCity", "City", "address-level2", 100],
  ["companyZipcode", "Postal code", "postal-code", 20],
  ["companyCountry", "Country", "country-name", 100],
] as const;

type AddressFields = Record<(typeof fields)[number][0], string>;

function isPostalAddressError(error: {
  response?: { status?: number; data?: { code?: string; message?: string; error?: string } };
}) {
  const data = error.response?.data;
  const text = `${data?.message || ""} ${data?.error || ""}`;
  return (
    error.response?.status === 422 &&
    (data?.code === "POSTAL_ADDRESS_REQUIRED" ||
      text.includes("Add your business postal address before launching."))
  );
}

export function PostalAddressGate() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [values, setValues] = useState<AddressFields>({
    companyAddress: "",
    companyCity: "",
    companyZipcode: "",
    companyCountry: "",
  });
  const pending = useRef<((saved: boolean) => void) | null>(null);

  useEffect(() => {
    const interceptor = emailClient.interceptors.response.use(
      undefined,
      async (error) => {
        const { config } = error;
        if (
          !isPostalAddressError(error) ||
          !config ||
          config.addressRetried ||
          pending.current
        )
          throw error;
        try {
          const profile = await apiClient.get("/settings/profile");
          const data =
            profile.data?.payload?.data ?? profile.data?.data ?? profile.data ?? {};
          setValues({
            companyAddress: String(data.companyAddress || ""),
            companyCity: String(data.companyCity || ""),
            companyZipcode: String(data.companyZipcode || ""),
            companyCountry: String(data.companyCountry || ""),
          });
        } catch {
          /* keep empty fields */
        }
        const saved = await new Promise<boolean>((resolve) => {
          pending.current = resolve;
          setMessage("");
          setOpen(true);
        });
        if (!saved) throw new Error("Launch cancelled.");
        return emailClient.request({ ...config, addressRetried: true });
      },
    );
    return () => {
      emailClient.interceptors.response.eject(interceptor);
      pending.current?.(false);
    };
  }, []);

  function finish(saved: boolean) {
    pending.current?.(saved);
    pending.current = null;
    setOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value && !busy) finish(false);
      }}
    >
      <DialogContent className="bg-white">
        <DialogTitle>Add your business postal address</DialogTitle>
        <DialogDescription>
          Campaign emails need a real business address in the footer. Save it
          once and we will continue launching this campaign.
        </DialogDescription>
        <form
          className="grid gap-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const address = Object.fromEntries(
              fields.map(([key]) => [key, values[key].trim()]),
            ) as AddressFields;
            if (Object.values(address).some((value) => value.length < 2)) {
              setMessage("Enter a complete street address, city, postal code, and country.");
              return;
            }
            setBusy(true);
            try {
              await apiClient.put("/settings/profile", address);
              finish(true);
            } catch {
              setMessage(
                "Your address could not be saved. Check the details and try again.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {fields.map(([name, label, autoComplete, max]) => (
            <label key={name} className="text-sm font-medium">
              {label}
              <input
                required
                name={name}
                maxLength={max}
                autoComplete={autoComplete}
                value={values[name]}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [name]: event.target.value }))
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 p-2"
              />
            </label>
          ))}
          {message && (
            <p role="alert" className="text-sm text-red-700">
              {message}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={busy}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              onClick={() => finish(false)}
            >
              Cancel
            </button>
            <button
              disabled={busy}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white"
            >
              {busy ? "Saving…" : "Save and launch"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
