/** A whole car park, as it could stand after 90 minutes. scripts/check-design-java.mjs compiles and runs it. */
export const CAR_PARK = `enum Type { BIKE, CAR, TRUCK }

record Ticket(int spot, Type type, Instant from) { }

interface Pricing {
  long fee(Ticket t, Instant to);                       // in cents
}

class HourlyPricing implements Pricing {
  private final Map<Type, Long> perHour;
  HourlyPricing(Map<Type, Long> perHour) { this.perHour = Map.copyOf(perHour); }

  public long fee(Ticket t, Instant to) {
    long minutes = Duration.between(t.from(), to).toMinutes();
    long hours = Math.max(1, (minutes + 59) / 60);      // every started hour counts
    return hours * perHour.get(t.type());
  }
}

class Spot {
  final int number;
  final Type type;
  private final AtomicReference<String> car = new AtomicReference<>();
  Spot(int number, Type type) { this.number = number; this.type = type; }

  boolean tryTake(String plate) { return car.compareAndSet(null, plate); }
  boolean leave(String plate) { return car.compareAndSet(plate, null); }
}

class CarPark {
  private final List<Spot> spots;
  private final Map<String, Ticket> inside = new ConcurrentHashMap<>();
  private final Pricing pricing;
  private final Clock clock;

  CarPark(List<Spot> spots, Pricing pricing, Clock clock) {
    this.spots = List.copyOf(spots);
    this.pricing = pricing;
    this.clock = clock;
  }

  /** Empty when there is no free spot of this type. */
  Optional<Ticket> enter(String plate, Type type) {
    for (Spot s : spots) {
      if (s.type != type || !s.tryTake(plate)) continue;
      Ticket t = new Ticket(s.number, type, clock.instant());
      if (inside.putIfAbsent(plate, t) == null) return Optional.of(t);
      s.leave(plate);
      throw new IllegalStateException(plate + " is inside already");
    }
    return Optional.empty();
  }

  long leave(String plate) {
    Ticket t = inside.remove(plate);
    if (t == null) throw new IllegalArgumentException("unknown car " + plate);
    spots.stream().filter(s -> s.number == t.spot()).forEach(s -> s.leave(plate));
    return pricing.fee(t, clock.instant());
  }
}

class Main {
  public static void main(String[] args) {
    var prices = new HourlyPricing(Map.of(Type.BIKE, 1000L, Type.CAR, 2000L, Type.TRUCK, 5000L));
    var park = new CarPark(List.of(new Spot(1, Type.CAR), new Spot(2, Type.BIKE)), prices, Clock.systemUTC());

    System.out.println(park.enter("DL 4401", Type.CAR));    // spot 1
    System.out.println(park.enter("MH 1207", Type.CAR));    // Optional.empty: full
    System.out.println(park.leave("DL 4401"));              // 2000
    System.out.println(park.enter("MH 1207", Type.CAR));    // spot 1 again
  }
}`;
