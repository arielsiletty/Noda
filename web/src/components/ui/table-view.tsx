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
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-sm">
            {caption ? <caption className="sr-only">{caption}</caption> : null}
            <thead>
              <tr className="border-b border-rule">
                {columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className="px-3 py-3 text-[11px] font-medium tracking-wider text-ink-muted uppercase"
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
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-sm">
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <thead>
            <tr className="border-b border-rule">
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className="px-3 py-3 text-[11px] font-medium tracking-wider text-ink-muted uppercase"
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr
                key={getRowKey(row, index)}
                className="border-b border-rule/70 align-top last:border-b-0"
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-3 py-3.5 text-ink ${column.className ?? ""}`.trim()}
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
            <li key={getRowKey(row, index)} className="px-1 py-4">
              <dl className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] gap-x-3 gap-y-2">
                {columns.map((column) => (
                  <div key={column.key} className="contents">
                    <dt className="pt-0.5 text-[11px] font-medium tracking-wider text-ink-muted uppercase">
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
