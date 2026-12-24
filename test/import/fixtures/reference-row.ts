// IMP-7: the row type of `select * from users;` on the reference schema (PostgreSQL fixtures).
export type UsersRow = { id: number; email: string; role: "USER" | "ADMIN"; created_at: Date; bio: string | null }
