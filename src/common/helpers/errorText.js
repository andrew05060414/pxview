// Pixiv answers with an error object, a failed connection throws a string.
const getErrorText = (error) => {
  if (!error || typeof error !== 'object' || error instanceof Error) {
    return String(error);
  }
  return (
    error.error?.user_message ||
    error.error?.message ||
    error.message ||
    JSON.stringify(error)
  );
};

export default getErrorText;
