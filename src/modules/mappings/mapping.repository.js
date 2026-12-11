class MappingRepository {
  collection;
  constructor(db) {
    this.collection = db.collection("airline_field_mappings");
  }
  async getActiveMapping(airlineCode, operation) {
    return this.collection.findOne({
      airline_code: airlineCode,
      operation,
      is_active: true
    });
  }
}
export {
  MappingRepository
};
