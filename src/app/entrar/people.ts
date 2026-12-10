import { db } from "@/lib/db";
import { SEAT_CLASS_LABEL, type SeatClass } from "@/lib/domain";

export interface SeatPerson {
  key: string;
  name: string;
  initials: string;
  seatName: string;
  className: string;
  status: string;
  pending: number;
}

export async function listSeatPeople(): Promise<SeatPerson[]> {
  const people = await db.person.findMany({ include: { seat: true }, orderBy: { id: "asc" } });
  const convs = await db.conversation.findMany();
  const pending = await db.conversationMessage.groupBy({ by: ["conversationId"], where: { state: "pendente" }, _count: true });
  const pendingByConv = new Map(pending.map((p) => [p.conversationId, p._count]));
  const order = ["helena", "otavio", "rafael", "camila", "diego", "beatriz", "marcos", "julia", "paulo", "sofia", "ana", "clara", "eduardo"];
  return people
    .map((p) => {
      const conv = convs.find((c) => c.personId === p.id);
      return {
        key: p.key,
        name: p.name,
        initials: p.initials,
        seatName: p.seat.name,
        className: SEAT_CLASS_LABEL[p.seat.class as SeatClass] ?? p.seat.class,
        status: p.status,
        pending: conv ? pendingByConv.get(conv.id) ?? 0 : 0,
      };
    })
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}
