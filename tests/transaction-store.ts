import { AppwriteException, type TablesDB } from "node-appwrite";

// Optimistic-transaction fake of the Appwrite boundary: a staged write whose row
// changed since it was staged is refused at commit with the backend's conflict type.
export class Store {
	rows = new Map<string, { value: Record<string, unknown>; version: number }>();
	txs = new Map<
		string,
		Map<string, { value: Record<string, unknown>; base: number }>
	>();
	next = 0;
	conflicts = 0;
	key(table: string, id: string) {
		return `${table}/${id}`;
	}
	seed(table: string, id: string, value: Record<string, unknown>) {
		const version = (this.rows.get(this.key(table, id))?.version ?? 0) + 1;
		this.rows.set(this.key(table, id), { value, version });
	}
	value(table: string, id: string) {
		return this.rows.get(this.key(table, id))?.value;
	}
	async getRow({
		tableId,
		rowId,
		transactionId,
	}: {
		tableId: string;
		rowId: string;
		transactionId?: string;
	}) {
		const key = this.key(tableId, rowId),
			staged = transactionId && this.txs.get(transactionId)?.get(key),
			row = this.rows.get(key);
		if (staged) return { ...staged.value, $id: rowId };
		if (!row) throw new AppwriteException("missing", 404, "row_not_found");
		return { ...row.value, $id: rowId, $updatedAt: String(row.version) };
	}
	async createTransaction() {
		const id = `tx${++this.next}`;
		this.txs.set(id, new Map());
		return { $id: id };
	}
	async updateRow({
		tableId,
		rowId,
		transactionId,
		data,
	}: {
		tableId: string;
		rowId: string;
		transactionId: string;
		data: Record<string, unknown>;
	}) {
		const key = this.key(tableId, rowId),
			writes = this.txs.get(transactionId),
			row = this.rows.get(key),
			staged = writes?.get(key);
		const value = { ...(staged?.value ?? row?.value), ...data };
		writes?.set(key, { value, base: staged?.base ?? row?.version ?? 0 });
		return { ...value, $id: rowId };
	}
	async updateTransaction({
		transactionId,
		commit,
	}: {
		transactionId: string;
		commit?: boolean;
		rollback?: boolean;
	}) {
		const writes = this.txs.get(transactionId);
		if (!writes) throw new Error("unknown transaction");
		this.txs.delete(transactionId);
		if (!commit) return;
		for (const [key, row] of writes)
			if ((this.rows.get(key)?.version ?? 0) !== row.base) {
				this.conflicts++;
				throw new AppwriteException("conflict", 409, "transaction_conflict");
			}
		for (const [key, row] of writes)
			this.rows.set(key, { value: row.value, version: row.base + 1 });
	}
	db() {
		return this as unknown as TablesDB;
	}
}
