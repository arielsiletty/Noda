import type { ReactNode } from "react";

export type TableColumn<T> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  className?: string;
};

export function TableView<T>({
  columns,
  rows,
  getRowKey,
  caption,
  empty,
  className = "",
}: {
  columns: Array<TableColumn<T>>;
  rows: T[];
  getRowKey: (row: T, index: number) => string | number;
  caption?: string;
  empty?: ReactNode;
  className?: string;
}) {
  if (rows.length === 0 && empty) {
    return (
      <div className={className}>
        <div className="hidden md:block">
          <table className="w-full border-collapse text-left text-sm">
            {caption ? <caption className="sr-only">{caption}</caption> : null}
            <thead>
              <tr className="border-b border-rule">
                {columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className="px-3 py-2 text-xs font-semibold text-ink-muted"
                  >
                    {column.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={columns.length} className="px-3 py-6">
                  {empty}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="py-4 md:hidden">{empty}</div>
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="hidden md:block">
        <table className="w-full border-collapse text-left text-sm">
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <thead>
            <tr className="border-b border-rule">
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className="px-3 py-2 text-xs font-semibold text-ink-muted"
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {rows.map((row, index) => (
              <tr key={getRowKey(row, index)} className="align-top">
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-3 py-3 text-ink ${column.className ?? ""}`.trim()}
                  >
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="md:hidden">
        <ul className="divide-y divide-rule border-y border-rule">
          {rows.map((row, index) => (
            <li key={getRowKey(row, index)} className="py-3">
              <dl className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1">
                {columns.map((column) => (
                  <div key={column.key} className="contents">
                    <dt className="text-xs font-medium text-ink-muted">
                      {column.header}
                    </dt>
                    <dd className="min-w-0 text-sm break-words text-ink">
                      {column.render(row)}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
