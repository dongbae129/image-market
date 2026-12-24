import axios, { type AxiosRequestConfig } from 'axios';
import { privateApi } from './axiosIntercepotr';

// Compatibility for older callers that still import newAxios.
export { privateApi as newAxios };

export const getFetch = async <T>(
  url: string,
  headers?: AxiosRequestConfig['headers']
): Promise<T> => {
  const res = await privateApi.get<T>(url, { headers });
  return res.data;
};

export const postFetch =
  <T>(url: string, data: T, headers?: AxiosRequestConfig) =>
  () =>
    axios.post(url, data, headers).then((res) => res.data);
