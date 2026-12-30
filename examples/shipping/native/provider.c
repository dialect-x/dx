#include "rate.h"
#include "wit-command.h"

// Computes the charge or returns the exact rejected count or price.
static bool bill_estimate(wit_call *call, bill_parcel parcel, int64_t *out, bill_problem *error) {
  (void)call;
  if (parcel.f_pieces <= 0) {
    error->tag = bill_problem_empty;
  } else if (parcel.f_pieces > 100) {
    error->tag = bill_problem_count;
    error->of.f_count = parcel.f_pieces;
  } else if (parcel.f_cents < 0 || parcel.f_cents > INT64_C(1000000000000)) {
    error->tag = bill_problem_price;
    error->of.f_price = parcel.f_cents;
  } else {
    int fee = parcel.f_via == bill_service_priority ? 700 : parcel.f_via == bill_service_ground ? 300 : 0;
    *out = parcel.f_cents * parcel.f_pieces + fee;
    return true;
  }
  return false;
}

/** Runs a guest with the shipping interface as its only native import. */
int main(int argc, char **argv) {
  if (argc != 2) return 2;
  const wit_provider provider = {&bill_interface, NULL};
  return wit_run(argv[1], NULL, &provider, 1);
}
