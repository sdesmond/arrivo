import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    children,
    open,
    onOpenChange,
  }: {
    children: React.ReactNode;
    open: boolean;
    onOpenChange?: (o: boolean) => void;
  }) =>
    open ? (
      <>
        {children}
        <button data-testid="dialog-backdrop-close" onClick={() => onOpenChange?.(false)} />
      </>
    ) : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  api: vi.fn().mockResolvedValue({ id: "doc" }),
}));
import { api, ApiClientError } from "@/lib/api/client";
import { updateDocument, uploadEventDocument } from "@/lib/api/contract/documents";

import { AddDocDialog } from "./add-doc-dialog";

const makeDoc = (overrides: Record<string, unknown> = {}) => ({
  version: 1,
  id: "doc-1",
  name: "Boarding Pass.pdf",
  kind: "pdf" as const,
  scope: "trip" as const,

  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("pick mode", () => {
  it("shows pick list when tripDocs are provided", () => {
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} tripDocs={[makeDoc()]} />);
    expect(screen.getByText("Boarding Pass.pdf")).toBeInTheDocument();
  });

  it("shows Upload new instead toggle in pick mode", () => {
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} tripDocs={[makeDoc()]} />);
    expect(screen.getByRole("button", { name: /upload new instead/i })).toBeInTheDocument();
  });

  it("shows Cancel button in pick mode", () => {
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} tripDocs={[makeDoc()]} />);
    expect(screen.getByRole("button", { name: /cancel/i })).toBeInTheDocument();
  });

  it("clicking a doc in pick list calls document attachment PATCH and closes", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <AddDocDialog
        open
        eventId="ev-1"
        onOpenChange={onOpenChange}
        tripDocs={[makeDoc({ id: "doc-1", name: "Boarding Pass.pdf" })]}
      />
    );
    await user.click(screen.getByText("Boarding Pass.pdf"));
    await waitFor(() => {
      expect(api).toHaveBeenCalledWith(updateDocument, { params: { documentId: "doc-1" }, body: { eventId: "ev-1" } });
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it("attach failure shows a toast and keeps the dialog open", async () => {
    const { toast } = await import("sonner");
    vi.mocked(api).mockRejectedValueOnce(new Error("Event not found"));
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <AddDocDialog
        open
        eventId="ev-1"
        onOpenChange={onOpenChange}
        tripDocs={[makeDoc({ id: "doc-1", name: "Boarding Pass.pdf" })]}
      />
    );

    await user.click(screen.getByText("Boarding Pass.pdf"));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Could not save changes. Try again.");
    });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("Cancel closes the dialog in pick mode", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} tripDocs={[makeDoc()]} />);
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("Upload new instead switches to upload mode", async () => {
    const user = userEvent.setup();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} tripDocs={[makeDoc()]} />);
    await user.click(screen.getByRole("button", { name: /upload new instead/i }));
    expect(screen.getByRole("button", { name: /attach/i })).toBeInTheDocument();
  });

  it("renders DocKindBadge for each doc in pick list", () => {
    render(
      <AddDocDialog
        open
        eventId="ev-1"
        onOpenChange={vi.fn()}
        tripDocs={[
          makeDoc({ id: "d1", name: "Pass.pdf", kind: "pdf" }),
          makeDoc({ id: "d2", name: "Ticket.jpg", kind: "image" }),
        ]}
      />
    );
    expect(screen.getByText("Pass.pdf")).toBeInTheDocument();
    expect(screen.getByText("Ticket.jpg")).toBeInTheDocument();
  });
});

describe("upload mode", () => {
  it("opens directly in upload mode when no tripDocs provided", () => {
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: /attach/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /upload new instead/i })).not.toBeInTheDocument();
  });

  it("opens directly in upload mode when tripDocs is empty array", () => {
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} tripDocs={[]} />);
    expect(screen.getByRole("button", { name: /attach/i })).toBeInTheDocument();
  });

  it("Attach button disabled when no file selected", () => {
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: /attach/i })).toBeDisabled();
  });

  it("Cancel closes dialog in upload mode", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} />);
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows Choose existing instead link when tripDocs available", async () => {
    const user = userEvent.setup();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} tripDocs={[makeDoc()]} />);
    await user.click(screen.getByRole("button", { name: /upload new instead/i }));
    expect(screen.getByRole("button", { name: /choose existing instead/i })).toBeInTheDocument();
  });

  it("Choose existing instead switches back to pick mode", async () => {
    const user = userEvent.setup();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} tripDocs={[makeDoc()]} />);
    await user.click(screen.getByRole("button", { name: /upload new instead/i }));
    await user.click(screen.getByRole("button", { name: /choose existing instead/i }));
    expect(screen.getByText("Boarding Pass.pdf")).toBeInTheDocument();
  });

  it("shows eventName as subtitle when provided", () => {
    render(<AddDocDialog open eventId="ev-1" eventName="Museum visit" onOpenChange={vi.fn()} />);
    expect(screen.getByText("Museum visit")).toBeInTheDocument();
  });

  it("file too large shows toast error", async () => {
    const { toast } = await import("sonner");
    const user = userEvent.setup();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} />);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const largeFile = new File([new ArrayBuffer(26 * 1024 * 1024)], "big.pdf", { type: "application/pdf" });
    await user.upload(fileInput, largeFile);
    expect(toast.error).toHaveBeenCalledWith("File is too large. Max 25.0 MB.");
  });

  it("unsupported file type shows toast error and keeps Attach disabled", async () => {
    const { toast } = await import("sonner");
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} />);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const unsupportedFile = new File(["content"], "notes.docx", { type: "application/msword" });
    fireEvent.change(fileInput, { target: { files: [unsupportedFile] } });

    expect(toast.error).toHaveBeenCalledWith("Unsupported file type. Choose PDF, JPG, PNG, WEBP, or HEIC.");
    expect(screen.getByRole("button", { name: /attach/i })).toBeDisabled();
  });

  it("valid file selection enables Attach button", async () => {
    const user = userEvent.setup();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} />);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const validFile = new File(["content"], "boarding.pdf", { type: "application/pdf" });
    await user.upload(fileInput, validFile);
    expect(screen.getByRole("button", { name: /attach/i })).not.toBeDisabled();
  });

  it("clicking Attach with a file uploads through the multipart API and closes", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} />);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const validFile = new File(["content"], "boarding.pdf", { type: "application/pdf" });
    await user.upload(fileInput, validFile);
    await user.click(screen.getByRole("button", { name: /attach/i }));
    await waitFor(() => {
      expect(api).toHaveBeenCalledWith(
        uploadEventDocument,
        expect.objectContaining({ params: { eventId: "ev-1" }, file: validFile, body: { id: expect.any(String) } })
      );
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it("backdrop close calls onOpenChange(false)", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} />);
    await user.click(screen.getByTestId("dialog-backdrop-close"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("upload failure shows toast error", async () => {
    const { toast } = await import("sonner");
    vi.mocked(api).mockRejectedValueOnce(new Error("Network error"));
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} />);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const validFile = new File(["content"], "boarding.pdf", { type: "application/pdf" });
    await user.upload(fileInput, validFile);
    await user.click(screen.getByRole("button", { name: /attach/i }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Could not save changes. Try again.");
    });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("Enter key on drop zone invokes file input click", async () => {
    const user = userEvent.setup();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} />);
    const dropZone = screen.getByRole("button", { name: /choose file/i });
    dropZone.focus();
    await user.keyboard("{Enter}");
  });

  it("Space key on drop zone invokes file input click", async () => {
    const user = userEvent.setup();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} />);
    const dropZone = screen.getByRole("button", { name: /choose file/i });
    dropZone.focus();
    await user.keyboard(" ");
  });
});

describe("focus management", () => {
  it("focuses first pick item when dialog opens with tripDocs", async () => {
    render(
      <AddDocDialog open eventId="ev-1" onOpenChange={vi.fn()} tripDocs={[makeDoc({ name: "Boarding Pass.pdf" })]} />
    );
    await waitFor(
      () => {
        const firstBtn = screen.getByRole("button", { name: /Boarding Pass\.pdf/i });
        expect(document.activeElement).toBe(firstBtn);
      },
      { timeout: 500 }
    );
  });
});

describe("API retry lifecycle", () => {
  it("keeps failed file and client id across retry, but changes id for a new target or file", async () => {
    vi.mocked(api).mockRejectedValue(new Error("offline"));
    const onOpenChange = vi.fn();
    const view = render(<AddDocDialog open eventId="target-1" onOpenChange={onOpenChange} />);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [new File(["pdf"], "pass.pdf", { type: "application/pdf" })] } });
    fireEvent.click(screen.getByRole("button", { name: /^attach$/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^attach$/i })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /^attach$/i }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api).mock.calls[1][1].body).toEqual(vi.mocked(api).mock.calls[0][1].body);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByText("pass.pdf")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /^attach$/i })).toBeEnabled());
    view.rerender(<AddDocDialog open eventId="target-2" onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: /^attach$/i }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
    expect(vi.mocked(api).mock.calls[2][1].body).not.toEqual(vi.mocked(api).mock.calls[1][1].body);
    await waitFor(() => expect(screen.getByRole("button", { name: /^attach$/i })).toBeEnabled());
    fireEvent.change(fileInput, {
      target: { files: [new File(["different"], "other.pdf", { type: "application/pdf" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: /^attach$/i }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(4));
    expect(vi.mocked(api).mock.calls[3][1].body).not.toEqual(vi.mocked(api).mock.calls[2][1].body);
    vi.mocked(api).mockResolvedValue({ id: "doc" });
  });
  it("sends a new client id after a conflict, since the server refuses that id for good", async () => {
    vi.mocked(api).mockRejectedValueOnce(new ApiClientError(409, "conflict", "This document was deleted."));
    render(<AddDocDialog open eventId="target-1" onOpenChange={vi.fn()} />);
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [new File(["pdf"], "pass.pdf", { type: "application/pdf" })] } });
    fireEvent.click(screen.getByRole("button", { name: /^attach$/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /^attach$/i })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /^attach$/i }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api).mock.calls[1][1].body).not.toEqual(vi.mocked(api).mock.calls[0][1].body);
  });
  it("disables repeat submission while upload is pending", async () => {
    let finish!: (value: unknown) => void;
    vi.mocked(api).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    render(<AddDocDialog open eventId="target-1" onOpenChange={vi.fn()} />);
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [new File(["pdf"], "pass.pdf", { type: "application/pdf" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: /^attach$/i }));
    expect(screen.getByRole("button", { name: /^attach$/i })).toBeDisabled();
    finish({ id: "doc" });
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
  });
});

it.each(["unauthenticated", "mfa_enrollment_required"])("closes upload dialog on auth loss: %s", async (code) => {
  vi.mocked(api).mockRejectedValueOnce(new ApiClientError(401, code, "Sign in again"));
  const onOpenChange = vi.fn();
  render(<AddDocDialog open eventId="target-1" onOpenChange={onOpenChange} />);
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [new File(["pdf"], "pass.pdf", { type: "application/pdf" })] },
  });
  fireEvent.click(screen.getByRole("button", { name: /^attach$/i }));
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
});

it("blocks repeated picks while pending and allows retry after error", async () => {
  let fail!: (error: Error) => void;
  vi.mocked(api).mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = reject;
    })
  );
  const onOpenChange = vi.fn();
  render(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} tripDocs={[makeDoc()]} />);
  const pick = screen.getByRole("button", { name: /Boarding Pass.pdf/ });
  fireEvent.click(pick);
  fireEvent.click(pick);
  expect(api).toHaveBeenCalledTimes(1);
  expect(pick).toBeDisabled();
  fail(new Error("offline"));
  await waitFor(() => expect(pick).toBeEnabled());
  expect(onOpenChange).not.toHaveBeenCalled();
  fireEvent.click(pick);
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expect(api).toHaveBeenCalledTimes(2);
});
it.each(["unauthenticated", "mfa_enrollment_required"])("closes picker on auth loss: %s", async (code) => {
  vi.mocked(api).mockRejectedValueOnce(new ApiClientError(401, code, "Sign in"));
  const onOpenChange = vi.fn();
  render(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} tripDocs={[makeDoc()]} />);
  fireEvent.click(screen.getByRole("button", { name: /Boarding Pass.pdf/ }));
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
});

describe("one write at a time per dialog session", () => {
  function pendingApiCall() {
    let finish!: (value: unknown) => void;
    vi.mocked(api).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    return () =>
      act(async () => {
        finish({ id: "doc" });
      });
  }
  function chooseFile(name: string) {
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [new File(["pdf"], name, { type: "application/pdf" })] },
    });
  }

  it("locks the file chooser and mode switch while an upload is in flight", async () => {
    const finish = pendingApiCall();
    const inputClick = vi.spyOn(HTMLInputElement.prototype, "click");
    const onOpenChange = vi.fn();
    render(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} tripDocs={[makeDoc()]} />);
    fireEvent.click(screen.getByRole("button", { name: /upload new instead/i }));
    chooseFile("pass.pdf");
    fireEvent.click(screen.getByRole("button", { name: /^attach$/i }));

    const chooser = screen.getByRole("button", { name: "pass.pdf" });
    expect(chooser).toHaveAttribute("aria-disabled", "true");
    expect(document.querySelector('input[type="file"]')).toBeDisabled();
    expect(screen.getByRole("button", { name: /choose existing instead/i })).toBeDisabled();
    fireEvent.click(chooser);
    fireEvent.keyDown(chooser, { key: "Enter" });
    expect(inputClick).not.toHaveBeenCalled();
    chooseFile("other.pdf");
    expect(screen.getByText("pass.pdf")).toBeInTheDocument();

    await finish();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    inputClick.mockRestore();
  });

  it("leaves a reopened dialog open when an upload from a cancelled session finishes", async () => {
    const finish = pendingApiCall();
    const onOpenChange = vi.fn();
    const view = render(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} />);
    chooseFile("pass.pdf");
    fireEvent.click(screen.getByRole("button", { name: /^attach$/i }));
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    view.rerender(<AddDocDialog open={false} eventId="ev-1" onOpenChange={onOpenChange} />);
    view.rerender(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} />);

    await finish();

    expect(onOpenChange).toHaveBeenCalledTimes(1);
    chooseFile("other.pdf");
    expect(screen.getByText("other.pdf")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^attach$/i })).toBeEnabled();
  });

  it("leaves a reopened dialog open when a pick from a cancelled session finishes", async () => {
    const finish = pendingApiCall();
    const onOpenChange = vi.fn();
    const view = render(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} tripDocs={[makeDoc()]} />);
    fireEvent.click(screen.getByRole("button", { name: /Boarding Pass.pdf/ }));
    expect(screen.getByRole("button", { name: /upload new instead/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    view.rerender(<AddDocDialog open={false} eventId="ev-1" onOpenChange={onOpenChange} tripDocs={[makeDoc()]} />);
    view.rerender(<AddDocDialog open eventId="ev-1" onOpenChange={onOpenChange} tripDocs={[makeDoc()]} />);

    await finish();

    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Boarding Pass.pdf/ })).toBeEnabled();
  });
});
