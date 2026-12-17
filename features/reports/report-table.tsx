import { Text } from "../presentation/language";
import { CsvButton } from "./csv-button";

export function ReportTable({ title, fields, rows }: { title: string; fields: string[]; rows: (string | number)[][] }) {
  return <section className="operations-card"><h2><Text>{title}</Text></h2><CsvButton filename={`${title}.csv`} headings={fields} rows={rows} />
    <table><thead><tr>{fields.map((heading) => <th key={heading}><Text>{heading}</Text></th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{value}</td>)}</tr>)}</tbody>
    </table>{!rows.length && <p><Text>No records for this selection.</Text></p>}
  </section>;
}
