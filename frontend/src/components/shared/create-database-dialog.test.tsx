import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/test/render";
import { createDatabase } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api-client";
import { useCreateDatabaseStore } from "@/store/useCreateDatabaseStore";
import { useToastStore } from "@/store/useToastStore";

import { CreateDatabaseDialog } from "./create-database-dialog";

vi.mock("@/lib/api/endpoints", () => ({ createDatabase: vi.fn() }));

const target = { connectionId: "c1", connectionName: "Local PG", engine: "postgres" };

beforeEach(() => {
  vi.clearAllMocks();
  useToastStore.setState({ toasts: [] });
  useCreateDatabaseStore.setState({ target: null });
});

describe("CreateDatabaseDialog", () => {
  it("renders nothing without a target", () => {
    renderWithProviders(<CreateDatabaseDialog />);
    expect(screen.queryByTestId("create-database-dialog")).not.toBeInTheDocument();
  });

  it("requires a name before submitting", async () => {
    useCreateDatabaseStore.setState({ target });
    renderWithProviders(<CreateDatabaseDialog />);
    fireEvent.click(screen.getByTestId("create-database-submit"));
    expect(await screen.findByText("Database name is required.")).toBeInTheDocument();
    expect(createDatabase).not.toHaveBeenCalled();
  });

  it("creates the database and closes on success", async () => {
    vi.mocked(createDatabase).mockResolvedValue({ name: "appdb" } as never);
    useCreateDatabaseStore.setState({ target });
    renderWithProviders(<CreateDatabaseDialog />);
    fireEvent.change(screen.getByTestId("create-database-name"), {
      target: { value: "appdb" },
    });
    fireEvent.click(screen.getByTestId("create-database-submit"));
    await waitFor(() => expect(createDatabase).toHaveBeenCalledWith("c1", "appdb"));
    await waitFor(() => expect(useCreateDatabaseStore.getState().target).toBeNull());
  });

  it("shows a clear error and stays open on failure", async () => {
    vi.mocked(createDatabase).mockRejectedValue(
      new ApiClientError("a database with that name already exists", "DATABASE_ALREADY_EXISTS", 409),
    );
    useCreateDatabaseStore.setState({ target });
    renderWithProviders(<CreateDatabaseDialog />);
    fireEvent.change(screen.getByTestId("create-database-name"), {
      target: { value: "appdb" },
    });
    fireEvent.click(screen.getByTestId("create-database-submit"));
    const err = await screen.findByTestId("create-database-error");
    expect(err).toHaveTextContent(/already exists/i);
    expect(useCreateDatabaseStore.getState().target).not.toBeNull();
  });
});
