import { PEOPLE, SEATS } from "@/content/seed/office";
import { SEAT_CLASS_LABEL } from "@/lib/domain";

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
  return PEOPLE.map((p) => {
    const seat = SEATS.find((s) => s.code === p.seat)!;
    return {
      key: p.key,
      name: p.name,
      initials: p.initials,
      seatName: seat.name,
      className: SEAT_CLASS_LABEL[seat.class],
      status: p.status,
      pending: 0,
    };
  });
}
