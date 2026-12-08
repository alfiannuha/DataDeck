import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/test/render";
import { applyStructure } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api-client";
import { useCreateTableStore } from "@/store/useCreateTableStore";
import { useToastStore } from "@/store/useToastStore";

import { CreateTableDialog } from "./create-table-dialog";

vi.mock("@/lib/api/endpoints", () => ({ applyStructure: vi.fn() }));

const target = {
  connectionId: "c1",
  connectionName: "Local PG",
  database: "app",
  schema: "public",
  engine: "postgres",
};

beforeEach(() => {
  vi.clearAllMocks();
  useToastStore.setState({ toasts: [] });
  useCreateTableStore.setState({ target: null });
});

describe("CreateTableDialog", () => {
  it("renders nothing without a target", () => {
    renderWithProviders(<CreateTableDialog />);
    expect(screen.queryByTestId("create-table-dialog")).not.toBeInTheDocument();
  });

  it("requires a table name", async () => {
    useCreateTableStore.setState({ target });
    renderWithProviders(<CreateTableDialog />);
    fireEvent.click(screen.getByTestId("create-table-submit"));
    expect(await screen.findByText("Table name is required.")).toBeInTheDocument();
    expect(applyStructure).not.toHaveBeenCalled();
  });

  it("submits a create_table operation with columns and primary key", async () => {
    vi.mocked(applyStructure).mockResolvedValue({ operation: "create_table", statements: 1 } as never);
    useCreateTableStore.setState({ target });
    renderWithProviders(<CreateTableDialog />);
    fireEvent.change(screen.getByTestId("create-table-name"), { target: { value: "orders" } });
    // The default first row is id/bigint/PK; add a second column.
    fireEvent.click(screen.getByTestId("create-table-add-column"));
    fireEvent.change(screen.getByLabelText("Column 2 name"), { target: { value: "note" } });
    fireEvent.change(screen.getByLabelText("Column 2 type"), { target: { value: "text" } });
    fireEvent.click(screen.getByTestId("create-table-submit"));

    await waitFor(() => expect(applyStructure).toHaveBeenCalledTimes(1));
    const body = vi.mocked(applyStructure).mock.calls[0][1] as Record<string, unknown>;
    expect(body.operation).toBe("create_table");
    expect(body.table).toBe("orders");
    expect(body.schema).toBe("public");
    expect(Array.isArray(body.columns)).toBe(true);
    expect((body.columns as unknown[]).length).toBe(2);
    expect(body.primary_key).toEqual(["id"]);
    await waitFor(() => expect(useCreateTableStore.getState().target).toBeNull());
  });

  it("shows a clear error and stays open on failure", async () => {
    vi.mocked(applyStructure).mockRejectedValue(
      new ApiClientError('relation "orders" already exists', "TABLE_DATA_FAILED", 400),
    );
    useCreateTableStore.setState({ target });
    renderWithProviders(<CreateTableDialog />);
    fireEvent.change(screen.getByTestId("create-table-name"), { target: { value: "orders" } });
    fireEvent.click(screen.getByTestId("create-table-submit"));
    expect(await screen.findByTestId("create-table-error")).toHaveTextContent(/already exists/i);
    expect(useCreateTableStore.getState().target).not.toBeNull();
  });
});
