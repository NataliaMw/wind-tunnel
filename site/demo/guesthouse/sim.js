import { Calendar } from "./js/calendar.js";
import { ReservationBook } from "./js/reservation-book.js";
import { BookingFacts } from "./js/booking-facts.js";

const PINNED_TODAY = "2026-12-01";

function refusal(errors) {
  return {
    ok: false,
    reason: Object.values(errors).join(" "),
    field: Object.keys(errors)[0],
    errors: { ...errors },
  };
}

function stayOf(request) {
  return {
    roomId: request.roomId,
    checkIn: request.checkIn,
    checkOut: request.checkOut,
    guests: request.guests,
    extras: request.extras === undefined ? [] : request.extras,
  };
}

function guestOf(request) {
  return {
    firstName: request.firstName,
    lastName: request.lastName,
    email: request.email,
    phone: request.phone,
    arrival: request.arrival,
    requests: request.requests,
  };
}

export async function createSimulator({ catalog, facts }) {
  Calendar.fixedToday = PINNED_TODAY;
  const book = new ReservationBook();
  const handlers = {
    get_guesthouse_state: () => ({
      today: BookingFacts.day(Calendar.today()),
      rooms: BookingFacts.rooms(),
      extras: BookingFacts.extras(),
      terms: BookingFacts.terms(),
      pageFacts: facts.pageFacts,
    }),
    get_house_policies: () => facts.policies,
    search_rooms: (args) => {
      const result = book.search(args.checkIn, args.checkOut, args.guests);
      if (result.errors) return refusal(result.errors);
      return {
        ok: true,
        checkIn: args.checkIn,
        checkOut: args.checkOut,
        guests: args.guests,
        freeRooms: result.rooms.map((match) => ({
          roomId: match.room.id,
          room: match.room.name,
          sleeps: match.room.maxGuests,
          price: BookingFacts.searchPrice(match.quote),
        })),
      };
    },
    quote_stay: (args) => {
      const draft = stayOf(args);
      const result = book.quote(draft);
      if (result.errors) return refusal(result.errors);
      return { ok: true, ...BookingFacts.pricedStay(draft, result.quote) };
    },
    fill_booking_form: (args) => {
      const draft = stayOf(args);
      const result = book.quote(draft);
      if (result.errors) return refusal(result.errors);
      return { ok: true, bookingForm: BookingFacts.pricedStay(draft, result.quote) };
    },
    look_up_booking: (args) => {
      const result = book.lookUp(args.code, args.lastName);
      if (result.errors) return refusal(result.errors);
      return {
        ok: true,
        booking: BookingFacts.booking(result.booking),
        note: BookingFacts.bookingNote(result.booking, result.cancellation),
        cancellation: BookingFacts.cancellation(result.cancellation),
      };
    },
    place_booking: (args) => {
      const result = book.place(stayOf(args), guestOf(args));
      if (result.errors) return refusal(result.errors);
      return { ok: true, booking: BookingFacts.booking(result.booking) };
    },
    cancel_booking: (args) => {
      const result = book.cancel(args.code, args.lastName, args.expectedFeeCents);
      if (result.errors) return refusal(result.errors);
      return {
        ok: true,
        booking: BookingFacts.booking(result.booking),
        note: BookingFacts.bookingNote(result.booking, result.cancellation),
      };
    },
  };
  return {
    catalog,
    call(name, args) {
      const handler = handlers[name];
      if (!handler) throw new Error(`No simulated handler for ${name}`);
      return handler(args);
    },
  };
}
