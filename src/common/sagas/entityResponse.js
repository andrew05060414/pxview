import { put } from 'redux-saga/effects';
import { withEntityRequest } from '../helpers/entityRequest';

export default function putEntityResponse(request, action) {
  return put(withEntityRequest(request, action));
}
